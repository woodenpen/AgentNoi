# 0123. Read a built-in provider key from a user-selected local file

Status: Accepted

Some owners already keep a service key outside the checkout and want to keep a single copy.

A launcher can provide an absolute file path in `NOI_DEEPSEEK_KEY_FILE`. The host consumes
and clears that variable before launching tools. It reads one key from a small regular file
at startup. The renderer receives the existing readiness flag. Rotate the key by updating the
external file and restarting the host. The application never rewrites that file.

Service keys saved by the owner take precedence. The optional file supplies a key only when
resolving the catalog provider `deepseek`. A custom endpoint with a similar name or provider
field receives no file credential. If no usable file is available, normal environment lookup
still applies. Existing model execution boundaries, including credentials needed by an explicitly
selected model worker, are unchanged.

This option avoids copying a key into a profile. Users still need to restrict access to the
file and keep it outside repositories and shared workspaces.
