import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { classify, FigError } from '../errors.js';
import { acquireLock, privateDir } from '../storage.js';
import { subprocess } from '../subprocess.js';

const modelURL = 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx';
const modelSize = 4_574_861;
const sha256 = '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8';
const python = (dir: string) => join(dir, 'venv', 'bin', 'python');
const model = (dir: string) => join(dir, 'u2netp.onnx');

const segment = `
import io, sys
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageChops

options = ort.SessionOptions()
options.intra_op_num_threads = 2
options.inter_op_num_threads = 1
session = ort.InferenceSession(sys.argv[1], sess_options=options, providers=["CPUExecutionProvider"])
image = Image.open(io.BytesIO(sys.stdin.buffer.read())).convert("RGBA")
pixels = np.asarray(image.convert("RGB").resize((320, 320), Image.Resampling.LANCZOS), dtype=np.float32)
pixels /= max(1.0, float(pixels.max()))
mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
tensor = ((pixels - mean) / std).transpose(2, 0, 1)[None, ...]
prediction = session.run(None, {session.get_inputs()[0].name: tensor})[0][0, 0]
if not np.isfinite(prediction).all() or float(np.ptp(prediction)) <= 1e-7:
    raise ValueError("invalid mask")
mask = (255 * (prediction - prediction.min()) / np.ptp(prediction)).astype(np.uint8)
alpha = Image.fromarray(mask).resize(image.size, Image.Resampling.LANCZOS)
image.putalpha(ImageChops.multiply(alpha, image.getchannel("A")))
image.save(sys.stdout.buffer, format="PNG")
`;

export async function backgroundAvailable(dir: string) {
  try {
    await access(python(dir), constants.X_OK);
    await access(model(dir), constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export async function removeBackground(dir: string, input: Buffer, signal: AbortSignal) {
  if (!(await verifyBackground(dir))) throw new FigError('background');
  try {
    return await subprocess(python(dir), ['-I', '-c', segment, model(dir)], {
      signal,
      input,
      maxOutput: 11_000_000,
    });
  } catch (error) {
    signal.throwIfAborted();
    throw classify(error, 'segment');
  }
}

export async function setupBackground(dir: string, signal: AbortSignal) {
  const parent = dirname(dir);
  await privateDir(parent);
  const unlock = await acquireLock(join(parent, 'background.lock'));
  let staged: string | undefined;
  try {
    if (await verifyBackground(dir)) return;
    staged = await mkdtemp(join(parent, '.background-'));
    const file = await subprocess(
      'curl',
      [
        '--fail',
        '--silent',
        '--show-error',
        '--location',
        '--max-redirs',
        '5',
        '--proto',
        '=https',
        '--proto-redir',
        '=https',
        modelURL,
      ],
      { signal, maxOutput: modelSize },
    );
    if (file.length !== modelSize || createHash('sha256').update(file).digest('hex') !== sha256)
      throw new FigError('setup');
    await writeFile(model(staged), file, { mode: 0o600 });
    const venv = join(staged, 'venv');
    await subprocess('python3', ['-m', 'venv', venv], { signal, inherit: true });
    await subprocess(
      python(staged),
      [
        '-m',
        'pip',
        '--isolated',
        '--disable-pip-version-check',
        '--no-cache-dir',
        'install',
        '--only-binary=:all:',
        'numpy==2.5.5',
        'onnxruntime==1.32.0',
        'Pillow==13.0.0',
      ],
      { signal, inherit: true },
    );
    await subprocess(
      python(staged),
      [
        '-I',
        '-c',
        'import sys, onnxruntime, numpy, PIL; onnxruntime.InferenceSession(sys.argv[1], providers=["CPUExecutionProvider"])',
        model(staged),
      ],
      { signal },
    );
    await writeFile(join(staged, 'manifest'), 'U²-NetP · Apache-2.0\nSHA-256 ' + sha256 + '\n', {
      mode: 0o600,
    });
    // Só substitui um módulo anterior se o novo ambiente já tiver carregado o modelo.
    await rm(dir, { force: true, recursive: true });
    await rename(staged, dir);
  } catch (error) {
    signal.throwIfAborted();
    throw classify(error, 'setup');
  } finally {
    if (staged) await rm(staged, { force: true, recursive: true });
    await unlock();
  }
}

export async function verifyBackground(dir: string) {
  if (!(await backgroundAvailable(dir))) return false;
  const file = await readFile(model(dir));
  return file.length === modelSize && createHash('sha256').update(file).digest('hex') === sha256;
}
