// Estrelas de avaliação (★). Mostra a média com estrelas cheias /
// meia / vazias, e a quantidade de avaliações quando informada.
export function Stars({
  value,
  count,
  size = "1rem",
}: {
  value: number;
  count?: number;
  size?: string;
}) {
  const full = Math.floor(value);
  const half = value - full >= 0.5;
  const stars = [1, 2, 3, 4, 5].map((n) => {
    if (n <= full) return "★";
    if (n === full + 1 && half) return "⯨";
    return "☆";
  });
  return (
    <span
      className="stars"
      style={{ fontSize: size }}
      role="img"
      aria-label={
        count === undefined
          ? `Avaliação ${value.toFixed(1)} de 5`
          : `Avaliação ${value.toFixed(1)} de 5 (${count} ${
              count === 1 ? "avaliação" : "avaliações"
            })`
      }
    >
      <span className="stars-glyphs" aria-hidden="true">
        {stars.join("")}
      </span>
      {count !== undefined && count > 0 && (
        <span className="stars-count">
          {" "}
          {value.toFixed(1)} ({count})
        </span>
      )}
    </span>
  );
}
