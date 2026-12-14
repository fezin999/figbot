import { rm } from 'node:fs/promises';
import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';
import type {
  AuthenticationCreds,
  AuthenticationState,
  SignalDataTypeMap,
} from '@whiskeysockets/baileys';
import { FigError } from '../errors.js';
import { readJSON, writeSnapshot } from '../storage.js';
import { directJid } from './self-chat-guard.js';

type Records = Record<string, Record<string, unknown>>;
type Persisted = { creds: AuthenticationCreds; records: Records };

function validCreds(value: unknown): value is AuthenticationCreds {
  if (!value || typeof value !== 'object') return false;
  const creds = value as Partial<AuthenticationCreds>;
  const pair = (key: { public: Uint8Array; private: Uint8Array } | undefined) =>
    Buffer.isBuffer(key?.public) &&
    key.public.length === 32 &&
    Buffer.isBuffer(key.private) &&
    key.private.length === 32;
  return (
    typeof creds.registered === 'boolean' &&
    Number.isInteger(creds.registrationId) &&
    typeof creds.advSecretKey === 'string' &&
    pair(creds.noiseKey) &&
    pair(creds.signedIdentityKey) &&
    pair(creds.signedPreKey?.keyPair) &&
    (!creds.me || !!directJid(creds.me.id)) &&
    (!creds.registered || !!creds.me)
  );
}

export class AuthStore {
  private pending = Promise.resolve();
  private failed = false;
  private retired = false;
  private readonly records: Records;
  readonly state: AuthenticationState;

  private constructor(
    private readonly path: string,
    initial?: Persisted,
  ) {
    this.records = Object.assign(Object.create(null) as Records, initial?.records);
    delete this.records['message-secret'];
    for (const [type, values] of Object.entries(this.records)) {
      this.records[type] = Object.assign(Object.create(null) as Records[string], values);
    }
    this.state = {
      creds: initial?.creds ?? initAuthCreds(),
      keys: {
        get: <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const result: Record<string, SignalDataTypeMap[T]> = Object.create(null);
          for (const id of ids) {
            let value = this.records[type]?.[id];
            if (value != null) {
              if (type === 'app-state-sync-key')
                value = proto.Message.AppStateSyncKeyData.create(
                  value as proto.Message.IAppStateSyncKeyData,
                );
              result[id] = value as SignalDataTypeMap[T];
            }
          }
          return result;
        },
        set: (data) => {
          if (this.failed) throw new FigError('storage');
          let dirty = false;
          for (const [type, entries] of Object.entries(data)) {
            if (type === 'message-secret') continue;
            dirty = true;
            const records = (this.records[type] ??= Object.create(null) as Records[string]);
            for (const [id, value] of Object.entries(entries)) {
              if (value == null) delete records[id];
              else records[id] = value;
            }
          }
          if (dirty) return this.save();
        },
      },
    };
  }

  static async open(path: string) {
    const value = await readJSON(path, 16_000_000, BufferJSON.reviver);
    if (value === undefined) return new AuthStore(path);
    const object = value as Partial<Persisted> | null;
    if (
      !validCreds(object?.creds) ||
      !object?.records ||
      typeof object.records !== 'object' ||
      Array.isArray(object.records) ||
      Object.values(object.records).some(
        (item) => !item || typeof item !== 'object' || Array.isArray(item),
      )
    ) {
      throw new FigError('storage');
    }
    return new AuthStore(path, object as Persisted);
  }

  get paired() {
    return !!this.state.creds.me;
  }

  update(patch: Partial<AuthenticationCreds>) {
    Object.assign(this.state.creds, patch);
    return this.save();
  }

  private save() {
    if (this.retired) return Promise.reject(new FigError('session'));
    // Aguardar o snapshot anterior antes de gravar garante ordem e atomicidade entre atualizações.
    const snapshot = JSON.stringify(
      { creds: this.state.creds, records: this.records },
      BufferJSON.replacer,
    );
    this.pending = this.pending.then(async () => {
      if (this.failed) throw new FigError('storage');
      try {
        await writeSnapshot(this.path, snapshot);
      } catch {
        this.failed = true;
        throw new FigError('storage');
      }
    });
    return this.pending;
  }

  flush() {
    return this.pending;
  }

  async clear() {
    this.retired = true;
    await this.pending.catch(() => {});
    await rm(this.path, { force: true });
  }
}
