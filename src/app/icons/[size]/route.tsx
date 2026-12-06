import { ImageResponse } from "next/og";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ size: string }> },
) {
  const { size } = await params;
  const px = size === "180" ? 180 : size === "192" ? 192 : 512;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#b4532a",
          color: "#fff",
          fontSize: px * 0.55,
          fontWeight: 700,
          fontFamily: "serif",
        }}
      >
        B
      </div>
    ),
    { width: px, height: px },
  );
}
