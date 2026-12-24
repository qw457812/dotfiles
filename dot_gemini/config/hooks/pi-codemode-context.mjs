import { readFileSync } from "node:fs";

const file = process.env.PI_AGY_CODEMODE_FILE;
if (!file) {
  process.stdout.write("{}");
  process.exit(0);
}

try {
  const content = readFileSync(file, "utf8").trim();
  if (!content) {
    process.stdout.write("{}");
    process.exit(0);
  }
  process.stdout.write(
    JSON.stringify({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: content,
          },
        },
      ],
    }),
  );
} catch {
  process.stdout.write("{}");
}
