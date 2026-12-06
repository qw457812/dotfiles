import errno
import fcntl
import os
import pty
import re
import select
import signal
import sys
import termios
import tty

PREFIX = b"\x1b]7501;state="
REPORT = re.compile(rb"\x1b\x1b|\x1b\]7501;state=[^\x07\x1b]{0,4096}(?:\x07|\x1b\\|\x1b?\Z)")


def wrap_reports(data):
    # PTY reads can split a report anywhere; keep only an incomplete suffix.
    offset = 0
    output = bytearray()
    for match in REPORT.finditer(data):
        output.extend(data[offset:match.start()])
        report = match[0]
        if report == b"\x1b\x1b":
            output.extend(report)
        elif report.endswith((b"\x07", b"\x1b\\")):
            output.extend(b"\x1bPtmux;" + report.replace(b"\x1b", b"\x1b\x1b") + b"\x1b\\")
        else:
            return output, report
        offset = match.end()
    tail = data[offset:]
    start = tail.rfind(b"\x1b", max(0, len(tail) - len(PREFIX)))
    if start >= 0 and PREFIX.startswith(tail[start:]):
        output.extend(tail[:start])
        return output, tail[start:]
    output.extend(tail)
    return output, b""


def write(fd, data):
    remaining = memoryview(data)
    while remaining:
        remaining = remaining[os.write(fd, remaining):]


def main(argv):
    if not os.environ.get("TMUX") or not (os.isatty(0) and os.isatty(1)):
        os.execvp(argv[0], argv)

    mode = termios.tcgetattr(0)
    size = fcntl.ioctl(0, termios.TIOCGWINSZ, bytes(8))
    pid, master = pty.fork()
    if pid == 0:
        termios.tcsetattr(0, termios.TCSANOW, mode)
        fcntl.ioctl(0, termios.TIOCSWINSZ, size)
        os.execvp(argv[0], argv)

    status = None

    def resize(*_):
        size = fcntl.ioctl(0, termios.TIOCGWINSZ, bytes(8))
        fcntl.ioctl(master, termios.TIOCSWINSZ, size)

    def child_changed(*_):
        nonlocal status
        if status is not None:
            return
        changed, result = os.waitpid(pid, os.WNOHANG | os.WUNTRACED)
        if not changed:
            return
        if os.WIFSTOPPED(result):
            termios.tcsetattr(0, termios.TCSANOW, mode)
            os.kill(os.getpid(), signal.SIGSTOP)
            tty.setraw(0, termios.TCSANOW)
            resize()
            os.killpg(pid, signal.SIGCONT)
        else:
            status = result

    signal.signal(signal.SIGWINCH, resize)
    signal.signal(signal.SIGCHLD, child_changed)
    pending = b""
    inputs = [master, 0]
    try:
        tty.setraw(0, termios.TCSANOW)
        child_changed()
        while True:
            ready, _, _ = select.select(inputs, [], [])
            if master in ready:
                try:
                    data = os.read(master, 65536)
                except OSError as error:
                    if error.errno != errno.EIO:
                        raise
                    data = b""
                if not data:
                    write(1, pending)
                    break
                output, pending = wrap_reports(pending + data)
                write(1, output)
            if 0 in ready:
                data = os.read(0, 4096)
                if data:
                    write(master, data)
                else:
                    inputs.remove(0)
    finally:
        signal.signal(signal.SIGCHLD, signal.SIG_DFL)
        signal.signal(signal.SIGWINCH, signal.SIG_DFL)
        termios.tcsetattr(0, termios.TCSANOW, mode)
        os.close(master)
    if status is None:
        _, status = os.waitpid(pid, 0)
    code = os.waitstatus_to_exitcode(status)
    return code if code >= 0 else 128 - code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
