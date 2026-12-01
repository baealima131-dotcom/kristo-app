import qrcode from "qrcode-generator";
import React, { useMemo } from "react";
import { View } from "react-native";

/**
 * Kristo QR shortcuts: draws a QR code with plain Views (pure JS encoder, no native module, no SVG).
 * Each row is drawn as runs of dark modules, so a typical code needs a few hundred small Views.
 * A white quiet zone (4 modules) surrounds the code so phone cameras read it reliably.
 */

const QUIET_MODULES = 4;

export function qrModuleRows(value: string): boolean[][] {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const rows: boolean[][] = [];
  for (let r = 0; r < count; r += 1) {
    const row: boolean[] = [];
    for (let c = 0; c < count; c += 1) row.push(qr.isDark(r, c));
    rows.push(row);
  }
  return rows;
}

/** Dark runs of one row as [start, length] pairs. */
function darkRuns(row: boolean[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i <= row.length; i += 1) {
    const dark = i < row.length && row[i];
    if (dark && start < 0) start = i;
    if (!dark && start >= 0) {
      runs.push([start, i - start]);
      start = -1;
    }
  }
  return runs;
}

export function QrCodeView({ value, size = 240 }: { value: string; size?: number }) {
  const rows = useMemo(() => qrModuleRows(value), [value]);
  const total = rows.length + QUIET_MODULES * 2;
  const cell = Math.max(1, Math.floor(size / total));
  const side = cell * total;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="QR code"
      style={{ width: side, height: side, backgroundColor: "#FFFFFF", padding: cell * QUIET_MODULES, borderRadius: 12 }}
    >
      {rows.map((row, r) => (
        <View key={r} style={{ height: cell, width: cell * row.length }}>
          {darkRuns(row).map(([start, length]) => (
            <View
              key={start}
              style={{ position: "absolute", left: start * cell, top: 0, width: length * cell, height: cell, backgroundColor: "#000000" }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
