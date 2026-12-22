import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/util";
export default function manifest(): MetadataRoute.Manifest {
  return { name: APP_NAME, short_name: APP_NAME, start_url: "/app", display: "standalone", background_color: "#e8eff0", theme_color: "#0a3b42", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] };
}
