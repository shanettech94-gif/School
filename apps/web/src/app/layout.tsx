import type { Metadata } from "next";
import "@fontsource-variable/open-sans";
import "./globals.css";
import { ThemeProvider } from "./theme";

export const metadata: Metadata = {
  title: "Nexalys Edu Core",
  description: "Nexalys Edu Core school management platform",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><ThemeProvider>{children}</ThemeProvider></body>
    </html>
  );
}
