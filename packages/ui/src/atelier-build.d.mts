import type ts from "typescript";
export function specializeRegular(compiler: typeof ts, code: string, id: string): string;
export function assertRegularSource(compiler: typeof ts, code: string, id: string): void;
export function atelierRegularBuild(compiler: typeof ts): {
  name: string;
  apply: "build";
  enforce: "pre";
  buildStart(): void;
  transform(code: string, id: string): { code: string; map: null } | null;
  generateBundle(): void;
};
