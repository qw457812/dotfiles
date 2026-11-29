if test -f "$HOME/.atuin/bin/env.fish"
    source "$HOME/.atuin/bin/env.fish"
end

status is-interactive; or exit

if type -q atuin
    atuin init fish --disable-up-arrow | source
end
