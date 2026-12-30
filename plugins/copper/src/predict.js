'use strict';
// Offline line completion. It learns from the lines in the open project and suggests the rest of a line
// only when the evidence is good, so most of the time it stays out of the way.
const tokens = s => s.match(/[A-Za-z_]\w*|\d+|[^\s\w]/g) || [];

class Predictor {
  constructor() {
    this.files = new Map();
    this.lines = new Map();
  }
  add(id, lang, text) {
    this.remove(id);
    const ls = text.split(/\r?\n/);
    const rec = { lang, list: [] };
    let prev = '';
    for (let i = 0; i < ls.length && i < 5000; i++) {
      const t = ls[i].trim();
      if (t.length < 6 || t.length > 140 || !/[A-Za-z]/.test(t)) {
        continue;
      }
      rec.list.push([t, prev]);
      prev = t;
    }
    this.files.set(id, rec);
    for (const [t, p] of rec.list) {
      const k = lang + t[0];
      const b = this.lines.get(k) || new Map();
      const e = b.get(t) || { n: 0, files: new Map(), prev: new Map() };
      e.n++;
      e.files.set(id, (e.files.get(id) || 0) + 1);
      e.prev.set(p, (e.prev.get(p) || 0) + 1);
      b.set(t, e);
      this.lines.set(k, b);
    }
  }
  remove(id) {
    const r = this.files.get(id);
    if (!r) {
      return;
    }
    this.files.delete(id);
    for (const [t, p] of r.list) {
      const b = this.lines.get(r.lang + t[0]);
      const e = b && b.get(t);
      if (!e) {
        continue;
      }
      if (--e.n <= 0) {
        b.delete(t);
        continue;
      }
      const f = e.files.get(id) - 1;
      f ? e.files.set(id, f) : e.files.delete(id);
      const q = e.prev.get(p) - 1;
      q > 0 ? e.prev.set(p, q) : e.prev.delete(p);
    }
  }
  /** @returns the text to add after the cursor, or '' */
  suggest(lang, id, before, prevLine) {
    const typed = before.trimStart();
    if (typed.length < 4 || /^(#|\/\/|\*)/.test(typed)) {
      return '';
    }
    const known =
      IDIOMS[lang] &&
      IDIOMS[lang].find(
        i => i.startsWith(typed) && i !== typed && typed.length >= Math.min(6, i.length * 0.4),
      );
    if (known) {
      return known.slice(typed.length);
    }
    const b = this.lines.get(lang + typed[0]);
    if (!b) {
      return '';
    }
    const pt = new Set(tokens(prevLine));
    let best;
    let top = 0;
    let total = 0;
    for (const [t, e] of b) {
      if (t.length - typed.length < 3 || !t.startsWith(typed)) {
        continue;
      }
      let s =
        1 + Math.log2(e.n) + (e.files.has(id) ? 1.5 : 0) + (e.prev.has(prevLine.trim()) ? 4 : 0);
      if (pt.size) {
        for (const [p] of e.prev) {
          const x = tokens(p);
          if (x.length) {
            s += Math.min(1.5, (x.filter(y => pt.has(y)).length / x.length) * 1.5) / e.prev.size;
          }
        }
      }
      total += s;
      if (s > top) {
        top = s;
        best = t;
      }
    }
    if (!best) {
      return '';
    }
    const sure = top / total;
    const share = typed.length / best.length; // confident pick, and enough typed to mean it
    return sure * (0.6 + share) >= 0.42 && (typed.length >= 8 || top >= 4)
      ? best.slice(typed.length)
      : '';
  }
}

const IDIOMS = {
  python: [
    'if __name__ == "__main__":',
    'import numpy as np',
    'import pandas as pd',
    'import matplotlib.pyplot as plt',
    'from machine import Pin',
    'from pathlib import Path',
    'from flask import Flask, render_template, request',
    'app = Flask(__name__)',
    'def __init__(self):',
    'except KeyboardInterrupt:',
  ],
  java: [
    'public static void main(String[] args) {',
    'import java.util.ArrayList;',
    'import java.util.HashMap;',
    'import java.util.Scanner;',
  ],
  cpp: [
    '#include <Arduino.h>',
    '#include <iostream>',
    '#include <vector>',
    'Serial.begin(115200);',
    'pinMode(LED_BUILTIN, OUTPUT);',
    'int main() {',
  ],
};

/** Tidies a model answer: no fences, no repeat of what is already after the cursor, a few lines at most. */
function clean(text, after, maxLines) {
  let s = text.replace(/<\|[^|]*\|>/g, '').replace(/^```\w*\n?|```$/g, '');
  const next = after
    .split('\n')
    .map(l => l.trim())
    .find(Boolean);
  const l = s.split('\n').slice(0, maxLines);
  if (next) {
    const i = l.findIndex((x, n) => n && x.trim() === next);
    if (i > 0) {
      l.length = i;
    }
  }
  s = l.join('\n').trimEnd();
  const tail = after.split('\n')[0].trim();
  if (tail && s.endsWith(tail)) {
    s = s.slice(0, -tail.length);
  }
  return s.trim() ? s : '';
}

module.exports = { Predictor, clean };
