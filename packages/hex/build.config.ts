import { defineBuildConfig } from "unbuild";

export default defineBuildConfig({
  entries: ["./src/index", "./src/tsl"],
  declaration: true,
  clean: true,
  externals: ["three", "three/tsl", "three/webgpu"],
  rollup: {
    emitCJS: true,
  },
});
