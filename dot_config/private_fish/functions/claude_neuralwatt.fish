function claude_neuralwatt --wraps=claude
    set -lx ANTHROPIC_BASE_URL https://api.neuralwatt.com
    set -lx ANTHROPIC_AUTH_TOKEN $NEURALWATT_API_KEY
    set -lx ANTHROPIC_DEFAULT_OPUS_MODEL nw-flash
    set -lx ANTHROPIC_DEFAULT_SONNET_MODEL nw-flash
    set -lx ANTHROPIC_DEFAULT_HAIKU_MODEL nw-flash

    set -lx CLAUDE_CODE_TMPDIR (test -n "$TERMUX_VERSION" && printf %s "$TMPDIR")
    command claude $argv
end
