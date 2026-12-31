// Minimal local typings for the ssh2 client subset Memes uses, so the
// terminal route type-checks without @types/ssh2. Runtime package: ssh2.
declare module "ssh2" {
  import { EventEmitter } from "events";

  export interface ConnectConfig {
    host: string;
    port: number;
    username: string;
    privateKey: string;
    readyTimeout?: number;
    hostVerifier?: (key: Buffer) => boolean;
  }

  export interface ClientChannel extends EventEmitter {
    stderr: EventEmitter;
    close(): void;
  }

  export class Client extends EventEmitter {
    connect(config: ConnectConfig): this;
    exec(
      command: string,
      callback: (err: Error | undefined, stream: ClientChannel) => void,
    ): void;
    end(): void;
  }
}
