import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BetterRead",
    short_name: "BetterRead",
    description: "Découvrez, suivez et critiquez vos lectures.",
    id: "/",
    start_url: "/",
    scope: "/",
    lang: "fr",
    display: "standalone",
    orientation: "any",
    // Le manifeste est statique (non lié au thème de l'utilisateur): couleur du thème clair par défaut.
    background_color: "#faf8f5",
    theme_color: "#b4532a",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
