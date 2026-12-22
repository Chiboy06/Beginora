// An in-memory stand-in: tests that reach the preferences need no phone storage.
class MMKV {
  data = new Map();
  set(k, v) { this.data.set(k, v); }
  getString(k) { return this.data.get(k); }
  getNumber(k) { return this.data.get(k); }
  getBoolean(k) { return this.data.get(k); }
  delete(k) { this.data.delete(k); }
  getAllKeys() { return [...this.data.keys()]; }
}
module.exports = { MMKV };
