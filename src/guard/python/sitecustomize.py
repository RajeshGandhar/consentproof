"""Loaded into Python processes of the system under test through PYTHONPATH. No change to the app's code.

Outbound web connections go to the recording proxy; anything else that is not loopback is refused and written down.
"""
import json
import os
import socket
import time

_PORT = int(os.environ.get("CONSENTPROOF_PORT", "0"))
_LOG = os.environ.get("CONSENTPROOF_GUARD_LOG")
_WEB = {80, 443, 8080, 8443}


def _log(**entry):
    try:
        with open(_LOG, "a", encoding="utf-8") as fh:
            fh.write(json.dumps({"process": os.environ.get("CONSENTPROOF_PROCESS", "app"), "pid": os.getpid(), "at": int(time.time() * 1000), **entry}) + "\n")
    except OSError:
        pass


def _local(host):
    host = host.decode() if isinstance(host, bytes) else host
    return host in (None, "", "localhost", "::1", "0.0.0.0", "::") or str(host).startswith(("127.", "::ffff:127."))


if _PORT and _LOG:
    _connect, _connect_ex, _getaddrinfo, _sendto = socket.socket.connect, socket.socket.connect_ex, socket.getaddrinfo, socket.socket.sendto

    def _route(sock, address):
        if sock.family not in (socket.AF_INET, socket.AF_INET6) or _local(address[0]):
            return address
        web = sock.type & socket.SOCK_STREAM and address[1] in _WEB
        _log(action="redirected" if web else "blocked", host=str(address[0]), port=address[1], protocol="tcp" if sock.type & socket.SOCK_STREAM else "udp")
        if not web:
            raise ConnectionRefusedError(f"ConsentProof blocked {address[0]}:{address[1]}")
        return ("127.0.0.1", _PORT)

    def connect(self, address):
        return _connect(self, _route(self, address))

    def connect_ex(self, address):
        return _connect_ex(self, _route(self, address))

    def sendto(self, data, *rest):
        if isinstance(rest[-1], tuple):
            _route(self, rest[-1])
        return _sendto(self, data, *rest)

    def getaddrinfo(host, port, *args, **kwargs):
        try:
            numeric = host is None or bool(_getaddrinfo(host, port, flags=socket.AI_NUMERICHOST))
        except (OSError, UnicodeError):
            numeric = False
        if _local(host) or numeric:
            return _getaddrinfo(host, port, *args, **kwargs)
        _log(action="name lookup answered locally", host=str(host))
        return _getaddrinfo("192.0.2.1", port, socket.AF_INET, *args[1:], **{k: v for k, v in kwargs.items() if k != "family"})

    socket.socket.connect, socket.socket.connect_ex, socket.socket.sendto, socket.getaddrinfo = connect, connect_ex, sendto, getaddrinfo
    _log(action="guard loaded")
