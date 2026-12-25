import icon from "../../../../resources/icon.png";

export function Logo({ size = 24 }: { size?: number }) {
  return (
    <img
      src={icon}
      width={size}
      height={size}
      alt="AgentNoi"
      draggable={false}
      className="shrink-0 object-contain"
    />
  );
}
