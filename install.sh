#!/bin/sh
set -eu

fail() {
    printf 'Shumi: %s\n' "$*" >&2
    exit 1
}

download() {
    curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 --output "$2" "$1"
}

quote_path() {
    printf '%s' "$1" | sed "s/'/'\\\\''/g"
}

# Recognize Shumi launchers without executing the existing command.
current_install() {
    if [ ! -e "$launcher" ] && [ ! -L "$launcher" ]; then
        return 0
    fi
    [ -f "$launcher" ] && [ ! -L "$launcher" ] && [ -r "$launcher" ] || return 1
    {
        IFS= read -r shebang && IFS= read -r signature && IFS= read -r command || return 1
        if IFS= read -r extra || [ -n "$extra" ]; then return 1; fi
    } < "$launcher"
    [ "$shebang" = '#!/bin/sh' ] || return 1
    case "$signature" in
        "$marker") kind=release ;;
        '# Local Shumi build') kind=local ;;
        *) return 1 ;;
    esac

    path="$data_dir/shumi-tui-"
    quoted="exec '$(quote_path "$path")"
    quoted_end="/shumi-tui' \"\$@\""
    plain="exec $path"
    plain_end='/shumi-tui "$@"'
    case "$command" in
        "$quoted"*"$quoted_end")
            name=${command#"$quoted"}
            name=${name%"$quoted_end"}
            ;;
        "$plain"*"$plain_end")
            [ "$kind" = local ] || return 1
            case "$path" in *[!a-zA-Z0-9_./-]*) return 1 ;; esac
            name=${command#"$plain"}
            name=${name%"$plain_end"}
            ;;
        *) return 1 ;;
    esac
    printf '%s\n' "$name" | LC_ALL=C grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+-[a-zA-Z0-9._-]+$' || return 1
    printf '%s:%s\n' "$kind" "$name"
}

confirm_upgrade() {
    if ! ( : </dev/tty ) 2>/dev/null; then
        printf 'To accept the update without a terminal, run: curl -fsSL https://shumi.run/install.sh | sh -s -- --yes\n' >&2
        return 1
    fi
    {
        printf 'Replace Shumi %s with %s? [y/N] ' "$1" "$2"
        IFS= read -r answer
    } </dev/tty >/dev/tty || return 1
    case "$answer" in [Yy]|[Yy][Ee][Ss]) return 0 ;; *) return 1 ;; esac
}

main() {
    case "$(uname -s):$(uname -m)" in
        Linux:x86_64) target=x86_64-unknown-linux-gnu ;;
        Linux:aarch64|Linux:arm64) target=aarch64-unknown-linux-gnu ;;
        Darwin:x86_64) target=x86_64-apple-darwin ;;
        Darwin:arm64) target=aarch64-apple-darwin ;;
        *) fail "Unsupported platform ($(uname -s) $(uname -m))." ;;
    esac

    [ -n "${HOME:-}" ] || fail 'Set HOME before running the installer.'
    assume_yes=false
    case "$#" in
        0) ;;
        1) [ "$1" = '--yes' ] || fail 'Usage: sh install.sh [--yes]'; assume_yes=true ;;
        *) fail 'Usage: sh install.sh [--yes]' ;;
    esac

    releases=https://shumi.run/releases
    bin_dir="$HOME/.local/bin"
    data_dir="$HOME/.local/share/shumi-tui"
    launcher="$bin_dir/shumi-tui"
    marker='# Managed by the Shumi installer'
    current=$(current_install) ||
        fail "An existing command is at $launcher. Move it before installing Shumi."

    umask 022
    mkdir -p "$data_dir" "$bin_dir"
    stage=$(mktemp -d "$data_dir/.install.XXXXXX")
    launcher_tmp=
    install_lock=
    trap '
        rm -rf "$stage"
        if [ -n "$launcher_tmp" ]; then rm -f "$launcher_tmp"; fi
        if [ -n "$install_lock" ]; then rmdir "$install_lock"; fi
    ' EXIT
    trap 'exit 1' HUP INT TERM

    download "$releases/$target.txt" "$stage/release" ||
        fail "Could not download release information for $target. Check the supported platforms at https://shumi.run/#install."
    {
        IFS= read -r version && IFS= read -r expected_checksum
    } < "$stage/release" || fail 'Incomplete release information.'
    printf '%s\n' "$version" | LC_ALL=C grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' ||
        fail 'Invalid release version.'
    case "$expected_checksum" in
        ''|*[!0123456789abcdef]*) fail 'Invalid release checksum.' ;;
    esac
    [ "${#expected_checksum}" -eq 64 ] || fail 'Invalid release checksum.'

    bundle="shumi-tui-$version-$target"
    installed_bundle="$data_dir/$bundle"
    if [ "$current" = "release:$version-$target" ] &&
        [ -x "$installed_bundle/shumi-tui" ] && [ -d "$installed_bundle/plugins" ]; then
        printf 'Shumi %s is already installed.\n' "$version"
        return 0
    fi
    if [ -n "$current" ] && [ "$assume_yes" = false ]; then
        installed_version=${current#*:}
        installed_version=${installed_version%%-*}
        case "$current" in local:*) installed_version="$installed_version (local build)" ;; esac
        if ! confirm_upgrade "$installed_version" "$version"; then
            printf 'Keeping Shumi %s.\n' "$installed_version"
            return 0
        fi
    fi

    archive="$stage/$bundle.tar.gz"
    download "$releases/$bundle.tar.gz" "$archive" || fail "Could not download $bundle."
    if command -v sha256sum >/dev/null 2>&1; then
        checksum=$(sha256sum < "$archive")
    else
        checksum=$(shasum -a 256 < "$archive")
    fi
    [ "${checksum%% *}" = "$expected_checksum" ] || fail 'Release checksum mismatch.'

    tar -xzf "$archive" -C "$stage"
    [ -x "$stage/$bundle/shumi-tui" ] && [ -d "$stage/$bundle/plugins" ] ||
        fail 'The archive is missing the Shumi executable or bundled plugins.'
    lock="$data_dir/.install-lock"
    mkdir "$lock" 2>/dev/null || fail 'Another installer is updating Shumi. Try again shortly.'
    install_lock=$lock
    if ! latest=$(current_install) || [ "$latest" != "$current" ]; then
        fail "The command at $launcher changed during installation. Run the installer again."
    fi
    if [ ! -d "$installed_bundle" ]; then
        mv "$stage/$bundle" "$installed_bundle" || fail "Could not install the bundle in $data_dir."
    fi
    [ -x "$installed_bundle/shumi-tui" ] && [ -d "$installed_bundle/plugins" ] ||
        fail "The installed bundle at $installed_bundle is incomplete."

    # Launch the executable directly so it can locate its sibling plugins on macOS too.
    executable=$(quote_path "$installed_bundle/shumi-tui")
    launcher_tmp=$(mktemp "$bin_dir/.shumi-tui.XXXXXX")
    printf '%s\n' '#!/bin/sh' "$marker" "exec '$executable' \"\$@\"" > "$launcher_tmp"
    chmod 755 "$launcher_tmp"
    mv -f "$launcher_tmp" "$launcher"
    launcher_tmp=

    printf 'Installed Shumi %s.\n' "$version"
    case ":${PATH:-}:" in
        *":$bin_dir:"*) printf 'Run shumi-tui to get started.\n' ;;
        *) printf 'Run %s, or add %s to your PATH.\n' "$launcher" "$bin_dir" ;;
    esac
}

main "$@"
