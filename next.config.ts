const config = {
  env: {
    NEXT_PUBLIC_DEMO:
      process.env.VERCEL === "1" && !process.env.NEXT_PUBLIC_AGENT_URL
        ? "1"
        : "0",
  },
  outputFileTracingRoot: process.cwd(),
  devIndicators: false as const,
};
export default config;
