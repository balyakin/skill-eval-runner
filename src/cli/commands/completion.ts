import { ConfigError } from '../../core/errors';

const commands = ['run', 'init', 'validate', 'report', 'list', 'doctor', 'completion'];
const adapters = ['claude', 'codex', 'openai-compat', 'dry-run'];
const sandboxes = ['docker', 'tmpdir'];
const reports = ['console', 'json', 'html', 'junit', 'markdown', 'github-actions', 'all'];

export async function completionCommand(shell: string): Promise<number> {
  if (shell === 'bash') {
    console.log(bashCompletion());
    return 0;
  }
  if (shell === 'zsh') {
    console.log(zshCompletion());
    return 0;
  }
  if (shell === 'fish') {
    console.log(fishCompletion());
    return 0;
  }
  throw new ConfigError('completion shell must be one of: bash, zsh, fish');
}

function bashCompletion(): string {
  return `_ser_completion() {
  local cur prev
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"
  case "$prev" in
    --adapter) COMPREPLY=( $(compgen -W "${adapters.join(' ')}" -- "$cur") ); return ;;
    --sandbox) COMPREPLY=( $(compgen -W "${sandboxes.join(' ')}" -- "$cur") ); return ;;
    --report|--format) COMPREPLY=( $(compgen -W "${reports.join(' ')}" -- "$cur") ); return ;;
    completion) COMPREPLY=( $(compgen -W "bash zsh fish" -- "$cur") ); return ;;
  esac
  if [[ "$COMP_CWORD" -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "${commands.join(' ')}" -- "$cur") )
    return
  fi
  COMPREPLY=( $(compgen -f -- "$cur") )
}
complete -F _ser_completion ser`;
}

function zshCompletion(): string {
  return `#compdef ser
_ser() {
  local -a commands adapters sandboxes reports
  commands=(${commands.map((item) => `'${item}'`).join(' ')})
  adapters=(${adapters.map((item) => `'${item}'`).join(' ')})
  sandboxes=(${sandboxes.map((item) => `'${item}'`).join(' ')})
  reports=(${reports.map((item) => `'${item}'`).join(' ')})
  _arguments \\
    '1:command:->cmds' \\
    '--adapter[Adapter]:adapter:($adapters)' \\
    '--sandbox[Sandbox]:sandbox:($sandboxes)' \\
    '--report[Report format]:report:($reports)' \\
    '--format[Report format]:format:(html junit markdown)' \\
    '*:file:_files'
  case $state in
    cmds) _describe 'commands' commands ;;
  esac
}
_ser "$@"`;
}

function fishCompletion(): string {
  const lines = [
    'complete -c ser -f',
    ...commands.map((command) => `complete -c ser -n "__fish_use_subcommand" -a "${command}"`),
    `complete -c ser -l adapter -a "${adapters.join(' ')}"`,
    `complete -c ser -l sandbox -a "${sandboxes.join(' ')}"`,
    `complete -c ser -l report -a "${reports.join(' ')}"`,
    'complete -c ser -l format -a "html junit markdown"',
  ];
  return lines.join('\n');
}
