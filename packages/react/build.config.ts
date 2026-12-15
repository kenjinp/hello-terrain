import { defineBuildConfig } from "unbuild"

export default defineBuildConfig({
  entries: ["./src/index"],
  declaration: true,
  clean: true,
  rollup: {
    emitCJS: true,
    output: { banner: '"use client";' },
    esbuild: {
      jsx: "automatic",
    },
  },
})