# KaggleKonnect

A private ChatGPT Sites MCP integration for inspecting a configured Kaggle notebook and dataset. Deploy using a private Sites project with the MCP capability and server-side secret KAGGLE_API_TOKEN. Set the notebook owner, notebook slug, dataset slug, and notebook version using the variable names in .env.example.

Read-only tools: connection_status, notebook_status, dataset_info, output_files, execution_progress. Output files and raw logs can be reviewed on Kaggle. The tools do not run notebooks, expose tokens, modify resources, or proxy signed download URLs. They do not require GPU time.

## Development

Node 24. No third-party runtime dependencies.

```
npm test
npm run build
npm run validate
```

The worker implements the Sites MCP discovery and tools protocol. The tests use a mock Kaggle API, so a real token is needed to verify live endpoint compatibility. For deployment, configure the Site's private project ID in .openai/hosting.json, with capabilities set to ["mcp"], and keep it owner-private. Do not publish until the intended private configuration is verified. The plugin is created when Sites publishes a private MCP-enabled Site.

API references:
- https://github.com/Kaggle/kaggle-cli
- https://github.com/Kaggle/kaggle-cli/issues/1200
- https://help.openai.com/en/articles/20001547-hosting-a-plugin-with-chatgpt-sites
