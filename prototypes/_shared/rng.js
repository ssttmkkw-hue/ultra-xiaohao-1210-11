/* 可复现随机数（mulberry32）+ 常用工具。UMD：浏览器挂 window.RNG，node 用 require。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RNG = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function make(seed) {
    var a = (seed == null ? (Math.random() * 4294967296) : seed) >>> 0;
    function r() {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    r.int = function (n) { return Math.floor(r() * n); };          // [0,n)
    r.range = function (lo, hi) { return lo + Math.floor(r() * (hi - lo + 1)); }; // [lo,hi]
    r.pick = function (arr) { return arr[Math.floor(r() * arr.length)]; };
    r.chance = function (p) { return r() < p; };
    r.shuffle = function (arr) { var a2 = arr.slice(); for (var i = a2.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a2[i]; a2[i] = a2[j]; a2[j] = t; } return a2; };
    r.weighted = function (items, wfn) { var tot = 0, ws = items.map(function (x) { var w = Math.max(0, wfn(x)); tot += w; return w; }); var x = r() * tot; for (var i = 0; i < items.length; i++) { x -= ws[i]; if (x <= 0) return items[i]; } return items[items.length - 1]; };
    return r;
  }
  return { make: make };
});
