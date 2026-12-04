import type { LedCommand } from './ledFigure';

// Minimal Web Serial types (Chrome/Edge); TypeScript's DOM library doesn't ship them.
interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals?(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  readonly writable: WritableStream<Uint8Array> | null;
}
interface SerialLike extends EventTarget {
  requestPort(): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}
const serial = (navigator as Navigator & { serial?: SerialLike }).serial;

const BAUD = 115200;
/** The command is sent again this often, so a panel that rebooted (opening the port can reset an ESP32) catches up. */
const REPEAT_MS = 1000;

export type LedStatus = 'unsupported' | 'disconnected' | 'connecting' | 'connected' | 'error';

/**
 * USB serial link to the ESP32 driving the LED panels. Tell it what to show with `show()`;
 * it sends a line when that changes and repeats it once a second.
 */
export class LedLink {
  status: LedStatus = serial ? 'disconnected' : 'unsupported';
  error = '';
  /** Last command handed to show(), sent or not. */
  command: LedCommand | null = null;
  onStatus: () => void = () => {};

  private port: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private sentAt = 0;
  private sent: LedCommand | null = null;
  private encoder = new TextEncoder();

  constructor() {
    serial?.addEventListener('disconnect', (e) => {
      if ((e as Event & { target: unknown }).target === this.port) void this.drop('disconnected');
    });
  }

  /** Reconnects to a port the user already allowed in an earlier visit, without asking. */
  async reconnect() {
    if (!serial || this.port) return;
    const [port] = await serial.getPorts();
    if (port) await this.open(port);
  }

  /** Asks the user to pick the ESP32's port (needs a click or key press). */
  async connect() {
    if (!serial) return;
    if (this.port) await this.drop('disconnected');
    try {
      await this.open(await serial.requestPort());
    } catch (e) {
      // Closing the picker without choosing is not an error.
      if ((e as DOMException).name === 'NotFoundError') this.setStatus('disconnected');
      else this.fail(e);
    }
  }

  async disconnect() {
    await this.drop('disconnected');
  }

  /** Call every frame with what the panels should show. */
  show(command: LedCommand, now = performance.now()) {
    this.command = command;
    if (!this.writer || (command === this.sent && now - this.sentAt < REPEAT_MS)) return;
    this.sent = command;
    this.sentAt = now;
    this.writer.write(this.encoder.encode(`${command}\n`)).catch((e) => this.fail(e));
  }

  private async open(port: SerialPortLike) {
    this.setStatus('connecting');
    try {
      await port.open({ baudRate: BAUD });
      // Release the auto-reset lines so the board runs normally instead of waiting in reset.
      await port.setSignals?.({ dataTerminalReady: false, requestToSend: false }).catch(() => {});
      this.port = port;
      this.writer = port.writable!.getWriter();
      this.sent = null;
      this.setStatus('connected');
    } catch (e) {
      this.fail(e);
    }
  }

  private async drop(status: LedStatus) {
    const { port, writer } = this;
    this.port = null;
    this.writer = null;
    this.sent = null;
    try {
      writer?.releaseLock();
      await port?.close();
    } catch {
      // The device may already be gone.
    }
    this.setStatus(status);
  }

  private fail(e: unknown) {
    this.error = e instanceof Error ? e.message : String(e);
    console.error('LED link:', e);
    void this.drop('error');
  }

  private setStatus(status: LedStatus) {
    if (status !== 'error') this.error = '';
    this.status = status;
    this.onStatus();
  }
}
