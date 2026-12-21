export function parse(src: string): { meta: Record<string, string | boolean | string[]>; body: string };
export function serialize(meta: Record<string, unknown>, body: string): string;
export function render(body: string): string;
export function slugify(s: string): string;
export function readingMinutes(body: string): number;
