import type { MetadataRoute } from "next";

// Ícones da marca (logo "Traço", 13/12/2026): arquivos oficiais da pasta da marca, sem redesenho.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AgroFlux",
    short_name: "AgroFlux",
    description: "Passaporte digital de recebíveis do agro",
    start_url: "/",
    display: "standalone",
    background_color: "#F6F5F0",
    theme_color: "#1E6B4A",
    icons: [
      { src: "/icons/agroflux-app-icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/agroflux-app-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
