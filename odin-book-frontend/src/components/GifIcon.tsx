interface GifIconProps {
  size?: number;
}

/** "GIF" glyph drawn in `currentColor` so it follows the surrounding text colour. */
const GifIcon = ({ size = 22 }: GifIconProps) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <rect x="2" y="3" width="20" height="18" rx="3.5" ry="3.5" />
    <text
      x="12"
      y="12.5"
      fontFamily="Inter Variable, Inter, Arial, sans-serif"
      fontSize="8"
      fontWeight="800"
      textAnchor="middle"
      dominantBaseline="central"
      fill="currentColor"
      stroke="none"
    >
      GIF
    </text>
  </svg>
);

export default GifIcon;
