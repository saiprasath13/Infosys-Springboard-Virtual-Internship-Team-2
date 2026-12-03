"use strict";
/**
 * Persistent store of completed negotiation records (one list per user).
 * Analytics are computed from these records, so they survive the 2-hour session TTL.
 * With a `file` the records are also written to disk (JSON); without one they stay in memory.
 */
const fs = require("fs");
const path = require("path");

class HistoryStore {
  constructor({ file = null, maxPerUser = 300, logger = console } = {}) {
    this.file = file;
    this.maxPerUser = maxPerUser;
    this.logger = logger;
    this.data = new Map();
    if (file) this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.file)) return;
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
      for (const [uid, list] of Object.entries(raw)) if (Array.isArray(list)) this.data.set(uid, list);
    } catch (error) {
      this.logger.warn?.(`Could not read ${this.file}: ${error.message}. Starting with an empty history.`);
    }
  }

  save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.data)));
      fs.renameSync(tmp, this.file);
    } catch (error) {
      this.logger.warn?.(`Could not save history: ${error.message}`);
    }
  }

  add(uid, record) {
    const list = this.data.get(uid) || [];
    const index = list.findIndex((r) => r.id === record.id);
    if (index >= 0) list[index] = record;
    else list.push(record);
    while (list.length > this.maxPerUser) list.shift();
    this.data.set(uid, list);
    this.save();
    return record;
  }

  addMany(uid, records) {
    const list = this.data.get(uid) || [];
    for (const record of records) if (!list.some((r) => r.id === record.id)) list.push(record);
    while (list.length > this.maxPerUser) list.shift();
    this.data.set(uid, list);
    this.save();
  }

  list(uid) {
    return [...(this.data.get(uid) || [])];
  }

  get(uid, id) {
    return (this.data.get(uid) || []).find((r) => r.id === id) || null;
  }

  clear(uid, origin = null) {
    const before = (this.data.get(uid) || []).length;
    const kept = origin ? (this.data.get(uid) || []).filter((r) => r.origin !== origin) : [];
    this.data.set(uid, kept);
    this.save();
    return before - kept.length;
  }
}

module.exports = { HistoryStore };
