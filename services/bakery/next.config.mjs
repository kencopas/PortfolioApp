export default {
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [
          { type: "host", value: "velvetpawbakery\\.com" },
          { type: "header", key: "x-forwarded-proto", value: "http" },
        ],
        destination: "https://velvetpawbakery.com/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www\\.velvetpawbakery\\.com" }],
        destination: "https://velvetpawbakery.com/:path*",
        permanent: true,
      },
    ];
  },
  output: "standalone",
  agentRules: false,
  devIndicators: false,
};
