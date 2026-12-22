# KaggleKonnect V2

Private ChatGPT Sites MCP integration for Kaggle. Keep the Site owner-private. Store KAGGLE_TOKEN (or legacy KAGGLE_API_TOKEN) only in server-side secrets.

## Tools
- connection_status: configuration check
- verify_connection: live notebook access check
- list_notebooks, list_datasets: experimental paginated discovery
- notebook_status: status and session ID when supplied by Kaggle
- dataset_info: dataset metadata
- output_files: output names and sizes, pagination
- execution_progress: selected runtime messages
- start_notebook: experimental submission with explicit saveRequest and confirm=true
- stop_notebook: experimental cancellation by explicit numeric sessionId

Read tools accept owner, notebook, dataset, version and pageToken where applicable. Defaults are retained from Site settings. Never infer a session ID from a notebook version. Do not blindly retry a submission after timeout.

## Development
Node 24, no third-party runtime dependencies.
Run npm test, npm run build, npm run validate. GitHub Actions runs these commands on push.

## Release gates
1. Verify CI passes.
2. Verify discovery and output response schemas against live Kaggle.
3. Verify SaveKernel and CancelKernelSession request and response schemas against official Kaggle clients.
4. Implement source/metadata retrieval and preservation before enabling one-command reruns.
5. Test execution on a disposable notebook with CPU before GPU tests.
6. Verify cancellation and terminal state before restarting.
7. Configure the actual private Site project ID in .openai/hosting.json and publish privately through Sites.
8. Verify MCP discovery and live tools after deployment.

Experimental tools now include get_notebook_source, prepare_notebook, run_notebook_by_name, save_notebook, restart_notebook and execution_logs. Restart checks session identity and refuses to submit until terminal status is observed; if cancellation remains pending, launch separately after checking status. The dashboard includes explicit confirmation for execution actions. Direct output downloads, quota reporting and dedicated dataset/parameter editing remain unimplemented. Accelerator and timeout fields require upstream schema verification. Mock tests do not establish live API compatibility. The existing deployed plugin is unchanged by repository commits.

API reference: https://github.com/Kaggle/kaggle-cli

## Official CLI fallback
Install the official kaggle package and configure credentials locally. Run python scripts/kaggle_cli.py --help. Supported operations: pull, push, save without running, output, files, status, logs, quota. Push/save require explicit confirmation. This is a local operator tool, not a deployed MCP backend. No private output is uploaded to GitHub. The worker also provides edit_notebook_metadata for previewing dataset changes and optional dashboard status polling. Direct MCP downloads and quota remain pending.

## V2 release notes
25 MCP tools include private notebook creation, bounded batch runs, guarded recovery and session discovery. The public status API may omit session IDs; cancellation then requires a verified ID or the Kaggle UI. Recovery requires confirmation and must not be blindly retried after uncertain submissions.

Large files and model weights: install the official Kaggle CLI, authenticate on the machine holding the files, and prepare a dataset-metadata.json. Run `python scripts/upload_dataset.py /path/to/files --mode create` to preview, then add `--confirm` to upload. Use `--mode version` for an existing dataset. This helper is not an MCP endpoint. Do not put credentials in the dataset directory.

Release gate: npm test, npm run build and npm run validate must pass; deploy the worker to the existing private Site and preserve its secrets. Live write tests require explicit confirmation and may consume GPU quota.
