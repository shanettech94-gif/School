import { notFound } from "next/navigation";
import type { ReactNode } from "react";

/** The only sections this shared page handles; any other /dashboard/<name> is a 404, not a page of made-up rows. */
const SECTIONS = new Set(["students", "teachers", "courses", "settings"]);

export default async function SectionLayout({ children, params }: { children: ReactNode; params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!SECTIONS.has(section.toLowerCase())) notFound();
  return children;
}
