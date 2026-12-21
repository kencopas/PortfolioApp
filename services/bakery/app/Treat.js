export default function Treat({ product: p }) {
  if (p.photo_url)
    return <img className="treat" src={p.photo_url} alt={p.name} />;
  const dark = [
    "red-velvet",
    "peppermint",
    "fudge",
    "gingerbread",
    "valentines",
  ].includes(p.id);
  const pink = p.category === "Valentine’s";
  const loaf = p.portion === "slice",
    square = loaf || p.portion === "brownie";
  const base =
    p.id === "red-velvet"
      ? "#903d37"
      : dark
        ? "#71402d"
        : pink
          ? "#efaa96"
          : "#dda05c";
  const jam = ["raspberry", "hearts"].includes(p.id);
  return (
    <svg className="treat" viewBox="0 0 280 130" aria-hidden="true">
      <rect
        width="280"
        height="130"
        fill={
          pink ? "#f3dbd6" : p.category === "Christmas" ? "#dce3d4" : "#eee0c8"
        }
      />
      <ellipse cx="140" cy="70" rx="107" ry="55" fill="#bc9a76" opacity=".32" />
      <ellipse cx="140" cy="65" rx="108" ry="55" fill="#fff8e9" />
      <ellipse
        cx="140"
        cy="65"
        rx="96"
        ry="46"
        fill="none"
        stroke="#e8d6b7"
        strokeWidth="2"
      />
      {[0, 1, 2].map((i) => (
        <g
          key={i}
          transform={`translate(${88 + 50 * i} ${i === 1 ? 76 : 54}) rotate(${i * 30 - 25})`}
        >
          {p.id === "blueberry" ? (
            <>
              <path fill="#bb714c" d="M-29 1 L-20 35 H20 L29 1Z" />
              <path
                stroke="#efc18b"
                strokeWidth="4"
                d="M-18 5L-13 32M-6 5L-4 32M6 5L4 32M18 5L13 32"
              />
              <ellipse cy="-10" rx="35" ry="25" fill={base} />
            </>
          ) : (
            [5, 0].map((y) =>
              square ? (
                <rect
                  key={y}
                  y={-31 + y}
                  x="-34"
                  rx="7"
                  width="68"
                  height="62"
                  fill={y ? "#81472d" : base}
                />
              ) : (
                <circle key={y} cy={y} r="35" fill={y ? "#a06037" : base} />
              ),
            )
          )}
          {Array.from({ length: 22 }, (_, j) => (
            <circle
              key={j}
              cx={Math.round(Math.cos(j * 9) * ((j * 7) % 26))}
              cy={
                p.id === "blueberry"
                  ? -12 + Math.round(Math.sin(j * 9) * 15)
                  : Math.round(Math.sin(j * 9) * ((j * 7) % 26))
              }
              r={j % 3 === 0 ? 4 : 1.7}
              fill={
                p.id === "blueberry"
                  ? "#444367"
                  : dark || pink || p.id === "shortbread"
                    ? "#ffe8bd"
                    : "#65351f"
              }
              opacity={j % 3 === 0 ? 0.95 : 0.55}
            />
          ))}
          {jam && <circle r="15" fill="#b23649" />}
          {(loaf || p.category === "Christmas") && (
            <path
              d="M-27 -10 Q0 -29 25 -12 L-24 -1 L22 5 L-17 17"
              fill="none"
              stroke="#fff0dd"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </g>
      ))}
    </svg>
  );
}
