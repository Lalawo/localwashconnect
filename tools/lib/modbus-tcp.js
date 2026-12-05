'use strict';
// Modbus TCP tối giản, không cần thư viện ngoài.
// Client: FC01 (coils), FC02 (discrete inputs), FC03 (holding), FC04 (input), FC05 (write coil),
//         FC06 (write register), FC16 (write registers).
// Server: dùng cho bộ giả lập PLC (tools/plc-simulator.js) và kiểm thử.
const net = require('node:net');
const { EventEmitter } = require('node:events');

class ModbusError extends Error {}

class ModbusTcpClient extends EventEmitter {
  constructor({ host, port = 502, unitId = 1, timeoutMs = 1500 }) {
    super();
    Object.assign(this, { host, port, unitId, timeoutMs });
    this.socket = null;
    this.connected = false;
    this.tid = 0;
    this.pending = new Map();
    this.buf = Buffer.alloc(0);
    this.queue = Promise.resolve();
  }

  connect() {
    if (this.connected) return Promise.resolve();
    if (this._connecting) return this._connecting;
    this._connecting = new Promise((resolve, reject) => {
      const s = net.createConnection({ host: this.host, port: this.port });
      const fail = (err) => { this._connecting = null; s.destroy(); reject(err); };
      s.setTimeout(this.timeoutMs, () => fail(new ModbusError('Hết thời gian kết nối Modbus')));
      s.once('error', fail);
      s.once('connect', () => {
        s.setTimeout(0);
        s.removeListener('error', fail);
        s.setNoDelay(true);
        this.socket = s;
        this.connected = true;
        this._connecting = null;
        s.on('data', (d) => this._onData(d));
        s.on('error', (e) => this.emit('error', e));
        s.on('close', () => this._onClose());
        resolve();
      });
    });
    return this._connecting;
  }

  close() { if (this.socket) this.socket.destroy(); }

  _onClose() {
    this.connected = false;
    this.socket = null;
    this.buf = Buffer.alloc(0);
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new ModbusError('Mất kết nối Modbus')); }
    this.pending.clear();
    this.emit('close');
  }

  _onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 7) {
      const len = this.buf.readUInt16BE(4);
      if (this.buf.length < 6 + len) break;
      const frame = this.buf.subarray(0, 6 + len);
      this.buf = this.buf.subarray(6 + len);
      const tid = frame.readUInt16BE(0);
      const p = this.pending.get(tid);
      if (!p) continue;
      this.pending.delete(tid);
      clearTimeout(p.timer);
      const pdu = frame.subarray(7);
      if (pdu[0] & 0x80) p.reject(new ModbusError(`PLC trả lỗi Modbus mã ${pdu[1]}`));
      else p.resolve(pdu);
    }
  }

  // Gửi tuần tự từng yêu cầu (nhiều PLC nhỏ không chịu được yêu cầu song song)
  _request(pdu) {
    const run = async () => {
      await this.connect();
      return new Promise((resolve, reject) => {
        this.tid = (this.tid + 1) & 0xffff;
        const tid = this.tid;
        const head = Buffer.alloc(7);
        head.writeUInt16BE(tid, 0);
        head.writeUInt16BE(0, 2);
        head.writeUInt16BE(pdu.length + 1, 4);
        head.writeUInt8(this.unitId, 6);
        const timer = setTimeout(() => {
          this.pending.delete(tid);
          reject(new ModbusError('PLC không trả lời (timeout)'));
          // Khung trễ có thể làm lệch luồng: đóng để kết nối lại sạch
          this.close();
        }, this.timeoutMs);
        this.pending.set(tid, { resolve, reject, timer });
        this.socket.write(Buffer.concat([head, pdu]));
      });
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  async _readRegs(fc, addr, count) {
    const pdu = Buffer.alloc(5);
    pdu.writeUInt8(fc, 0); pdu.writeUInt16BE(addr, 1); pdu.writeUInt16BE(count, 3);
    const r = await this._request(pdu);
    const out = [];
    for (let i = 0; i < count; i++) out.push(r.readUInt16BE(2 + i * 2));
    return out;
  }
  async _readBits(fc, addr, count) {
    const pdu = Buffer.alloc(5);
    pdu.writeUInt8(fc, 0); pdu.writeUInt16BE(addr, 1); pdu.writeUInt16BE(count, 3);
    const r = await this._request(pdu);
    const out = [];
    for (let i = 0; i < count; i++) out.push(!!(r[2 + (i >> 3)] & (1 << (i & 7))));
    return out;
  }
  readCoils(addr, count) { return this._readBits(1, addr, count); }
  readDiscreteInputs(addr, count) { return this._readBits(2, addr, count); }
  readHoldingRegisters(addr, count) { return this._readRegs(3, addr, count); }
  readInputRegisters(addr, count) { return this._readRegs(4, addr, count); }
  async writeCoil(addr, on) {
    const pdu = Buffer.alloc(5);
    pdu.writeUInt8(5, 0); pdu.writeUInt16BE(addr, 1); pdu.writeUInt16BE(on ? 0xff00 : 0, 3);
    await this._request(pdu);
  }
  async writeRegister(addr, value) {
    const pdu = Buffer.alloc(5);
    pdu.writeUInt8(6, 0); pdu.writeUInt16BE(addr, 1); pdu.writeUInt16BE(value & 0xffff, 3);
    await this._request(pdu);
  }
  async writeRegisters(addr, values) {
    const pdu = Buffer.alloc(6 + values.length * 2);
    pdu.writeUInt8(16, 0); pdu.writeUInt16BE(addr, 1); pdu.writeUInt16BE(values.length, 3);
    pdu.writeUInt8(values.length * 2, 5);
    values.forEach((v, i) => pdu.writeUInt16BE(v & 0xffff, 6 + i * 2));
    await this._request(pdu);
  }
}

// handler: { readHolding(a,n), readInput(a,n), writeHolding(a,values), readCoils?, readDiscrete?, writeCoil? }
function createModbusServer(handler) {
  return net.createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on('error', () => {});
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 7) {
        const len = buf.readUInt16BE(4);
        if (buf.length < 6 + len) break;
        const frame = buf.subarray(0, 6 + len);
        buf = buf.subarray(6 + len);
        const pdu = frame.subarray(7);
        const fc = pdu[0];
        let resp;
        try {
          const addr = pdu.readUInt16BE(1);
          if (fc === 3 || fc === 4) {
            const n = pdu.readUInt16BE(3);
            const vals = fc === 3 ? handler.readHolding(addr, n) : handler.readInput(addr, n);
            resp = Buffer.alloc(2 + n * 2);
            resp[0] = fc; resp[1] = n * 2;
            for (let i = 0; i < n; i++) resp.writeUInt16BE((vals[i] || 0) & 0xffff, 2 + i * 2);
          } else if (fc === 1 || fc === 2) {
            const n = pdu.readUInt16BE(3);
            const bits = fc === 1 ? handler.readCoils(addr, n) : handler.readDiscrete(addr, n);
            const bytes = Math.ceil(n / 8);
            resp = Buffer.alloc(2 + bytes);
            resp[0] = fc; resp[1] = bytes;
            bits.forEach((b, i) => { if (b) resp[2 + (i >> 3)] |= 1 << (i & 7); });
          } else if (fc === 5) {
            handler.writeCoil(addr, pdu.readUInt16BE(3) === 0xff00);
            resp = Buffer.from(pdu.subarray(0, 5));
          } else if (fc === 6) {
            handler.writeHolding(addr, [pdu.readUInt16BE(3)]);
            resp = Buffer.from(pdu.subarray(0, 5));
          } else if (fc === 16) {
            const n = pdu.readUInt16BE(3);
            const vals = [];
            for (let i = 0; i < n; i++) vals.push(pdu.readUInt16BE(6 + i * 2));
            handler.writeHolding(addr, vals);
            resp = Buffer.from(pdu.subarray(0, 5));
          } else {
            resp = Buffer.from([fc | 0x80, 1]);
          }
        } catch {
          resp = Buffer.from([fc | 0x80, 4]);
        }
        const head = Buffer.from(frame.subarray(0, 7));
        head.writeUInt16BE(resp.length + 1, 4);
        sock.write(Buffer.concat([head, resp]));
      }
    });
  });
}

module.exports = { ModbusTcpClient, createModbusServer, ModbusError };
