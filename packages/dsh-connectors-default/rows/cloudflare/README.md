# @loutres/dsh-connectors-default/cloudflare

Read and change Cloudflare accounts, zones, DNS, Workers, Pages, R2, KV, D1 and cache as the connected accounts. Row id `connector-cloudflare`.

Create the user API token as described in the [provider README](../cloudflare-provider/README.md).

## Tools

Read-only tools run without approval. The tools that change Cloudflare content ask the owner first. D1 SQL asks first even when it is a SELECT.

| Service            | Read tools                                                                                                                                    | Ask-first tools                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Accounts and zones | `cloudflare_list_accounts`, `cloudflare_list_zones`, `cloudflare_get_zone`, `cloudflare_get_zone_setting`                                     |                                                                                                              |
| DNS                | `cloudflare_list_dns_records`, `cloudflare_get_dns_record`                                                                                    | `cloudflare_create_dns_record`, `cloudflare_update_dns_record`, `cloudflare_delete_dns_record` (`dns-write`) |
| Workers            | `cloudflare_list_workers`, `cloudflare_get_worker`, `cloudflare_list_worker_versions`, `cloudflare_list_worker_deployments`                   | `cloudflare_deploy_worker_version` (`worker-deploy`)                                                         |
| Pages              | `cloudflare_list_pages_projects`, `cloudflare_get_pages_project`, `cloudflare_list_pages_deployments`, `cloudflare_get_pages_deployment_logs` | `cloudflare_retry_pages_deployment`, `cloudflare_rollback_pages_deployment` (`pages-deploy`)                 |
| R2                 | `cloudflare_list_r2_buckets`, `cloudflare_list_r2_objects`, `cloudflare_get_r2_object`                                                        | `cloudflare_put_r2_object`, `cloudflare_delete_r2_object` (`r2-write`)                                       |
| Workers KV         | `cloudflare_list_kv_namespaces`, `cloudflare_list_kv_keys`, `cloudflare_get_kv_value`                                                         | `cloudflare_put_kv_value`, `cloudflare_delete_kv_value` (`kv-write`)                                         |
| D1                 | `cloudflare_list_d1_databases`, `cloudflare_get_d1_schema`                                                                                    | `cloudflare_execute_d1_sql` (`d1-write`)                                                                     |
| Cache              |                                                                                                                                               | `cloudflare_purge_cache` (`cache-purge`)                                                                     |

`cloudflare_get_r2_object` saves the object to a file and needs `files.write`. `cloudflare_put_r2_object` reads a file and needs `files.read`. Objects larger than the configured limits are not saved or sent.

The KV metadata is read-only in this version. Writing a value would remove the metadata of an existing key, so `cloudflare_put_kv_value` refuses a key that has metadata.

R2 object keys and KV key names must not contain a `.` or `..` path segment. The platform's credential path check refuses such paths even when they are URL-encoded.
