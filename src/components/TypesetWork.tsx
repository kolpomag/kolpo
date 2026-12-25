import type { TypesetLine } from "@/data/content";

const styles = {
  heading: { fill: "#4e8f01", fontSize: 11.65, fontWeight: 700, fontFamily: "Arial, Helvetica, sans-serif" },
  voice: { fill: "#000", fontSize: 17, fontWeight: 700, fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  verse: { fill: "#000", fontSize: 17, fontWeight: 700, fontStyle: "italic", fontFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  noise: { fill: "#521b93", fontSize: 10.667, fontFamily: "Arial, Helvetica, sans-serif" },
} as const;

// Yerleşimi eserin parçası olan işler: her satır orijinal sayfadaki yerinde durur.
// textLength, yazı tipi farklı olan cihazlarda da satır genişliğini korur.
export default function TypesetWork({ viewBox, lines, label }: { viewBox: string; lines: TypesetLine[]; label: string }) {
  return (
    <svg viewBox={viewBox} role="group" aria-label={label} style={{ display: "block", width: "100%", maxWidth: "820px", height: "auto", letterSpacing: 0 }}>
      {lines.map((line, index) => (
        <text
          key={index}
          x={line.x}
          y={line.y}
          textLength={line.width}
          lengthAdjust="spacingAndGlyphs"
          aria-hidden={line.style === "noise" ? true : undefined}
          style={styles[line.style]}
        >
          {line.text}
        </text>
      ))}
    </svg>
  );
}
