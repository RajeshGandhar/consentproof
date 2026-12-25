"""Writes one synthetic person in many encodings, using only Python's standard library.

The tool under test is JavaScript. Producing the vectors here keeps the check independent of the tool's own code.
"""
import base64, bz2, gzip, hashlib, html, json, sys, urllib.parse, zlib

def vectors(p):
    E, P, N = p["email"], p["phone"], p["name"]
    e, d = E.strip().lower(), p["digits10"]
    first, last = p["first"], p["last"]
    sha = lambda s: hashlib.sha256(s.encode()).hexdigest()
    b64 = lambda s: base64.b64encode(s if isinstance(s, bytes) else s.encode()).decode()
    b64u = lambda s: base64.urlsafe_b64encode(s if isinstance(s, bytes) else s.encode()).decode().rstrip("=")
    raw = lambda s: hashlib.sha256(s.encode()).digest()
    J = lambda o: json.dumps(o)
    rows = []
    def add(group, label, field, body, url="https://collector.test/x", headers=None, expect=True):
        data = body if isinstance(body, bytes) else body.encode("utf-8")
        rows.append(dict(group=group, label=label, field=field, url=url, headers=headers or {}, body=base64.b64encode(data).decode(), expect=expect))

    add("raw", "email as typed", "email", J({"v": E}))
    add("raw", "phone as typed", "phone", J({"v": P}))
    add("raw", "name as typed", "name", J({"v": N}))
    add("raw", "email in a URL query", "email", "", "https://collector.test/x?u=" + urllib.parse.quote(E))
    add("raw", "email in the Referer header", "email", "", headers={"referer": "http://shop.test/o?email=" + urllib.parse.quote(E)})
    add("raw", "form body", "phone", urllib.parse.urlencode({"ph": "+91" + d}))
    add("raw", "multipart form", "name", '--b\r\nContent-Disposition: form-data; name="n"\r\n\r\n' + N + "\r\n--b--\r\n")

    add("normalised", "email lowercase", "email", J({"v": e}))
    add("normalised", "email without dots", "email", J({"v": e.split("@")[0].replace(".", "") + "@example.com"}))
    for label, v in [("+91 E.164", "+91" + d), ("91 and no plus", "91" + d), ("10 digits", d), ("leading 0", "0" + d), ("leading 0091", "0091" + d), ("dashes", d[:5] + "-" + d[5:]), ("brackets", "(+91) " + d[:5] + " " + d[5:])]:
        add("normalised", "phone " + label, "phone", J({"v": v}))
    add("normalised", "phone as a JSON number", "phone", '{"v":%s}' % d)
    add("normalised", "name lowercase, joined", "name", J({"v": (first + last).lower()}))
    add("normalised", "name reversed order", "name", J({"v": last.upper() + ", " + first.upper()}))

    add("hashed", "SHA-256 email (Meta em, GA4)", "email", J({"em": [sha(e)]}))
    add("hashed", "SHA-256 email, not normalised first", "email", J({"em": sha(E)}))
    add("hashed", "SHA-256 phone 91... (Meta ph)", "phone", J({"ph": sha("91" + d)}))
    add("hashed", "SHA-256 phone +91... (GA4)", "phone", J({"ph": sha("+91" + d)}))
    add("hashed", "SHA-256 phone 10 digits", "phone", J({"ph": sha(d)}))
    add("hashed", "SHA-256 first name (Meta fn)", "name", J({"fn": sha(first.lower())}))
    add("hashed", "SHA-256 last name (Meta ln)", "name", J({"ln": sha(last.lower())}))
    for alg in ("md5", "sha1", "sha384", "sha512"):
        add("hashed", alg.upper() + " email", "email", J({"h": hashlib.new(alg, e.encode()).hexdigest()}))
    add("hashed", "SHA-256 in capitals", "email", J({"h": sha(e).upper()}))
    add("hashed", "SHA-256 of MD5", "email", J({"h": sha(hashlib.md5(e.encode()).hexdigest())}))
    add("hashed", "SHA-256 twice", "email", J({"h": sha(sha(e))}))
    add("hashed", "hash glued to a prefix", "email", J({"id": "uid" + sha(e) + "v2"}))

    add("encoded", "base64 email", "email", J({"v": b64(e)}))
    add("encoded", "base64url of JSON", "phone", J({"v": b64u(J({"p": "+91" + d}))}))
    add("encoded", "base64 of raw SHA-256 bytes", "email", J({"v": b64(raw(e))}))
    add("encoded", "base64 of hex SHA-256", "email", J({"v": b64(sha(e))}))
    add("encoded", "hex of the text", "email", J({"v": e.encode().hex()}))
    add("encoded", "percent-encoded twice", "email", "v=" + urllib.parse.quote(urllib.parse.quote(e, safe=""), safe=""))
    add("encoded", "HTML entities", "email", J({"v": html.escape(e).replace("@", "&#64;")}))
    add("encoded", "JSON \\u escapes", "email", '{"v":"%s"}' % "".join("\\u%04x" % ord(c) for c in e))
    add("encoded", "JSON inside JSON", "email", J({"v": J({"w": J({"x": e})})}))
    add("encoded", "JWT payload", "email", J({"t": b64u(J({"alg": "HS256"})) + "." + b64u(J({"email": e})) + "." + b64u(b"\x01\x02\x03\xff" * 8)}))
    add("encoded", "gzip body", "phone", gzip.compress(J({"p": P}).encode()), headers={"content-encoding": "gzip"})
    add("encoded", "zlib body", "phone", zlib.compress(J({"p": P}).encode()), headers={"content-encoding": "deflate"})
    add("encoded", "base64 of gzip of JSON", "email", J({"v": b64(gzip.compress(J({"h": sha(e)}).encode()))}))
    add("encoded", "JSON lines (Sentry envelope)", "email", J({"event_id": "1"}) + "\n" + J({"type": "event"}) + "\n" + J({"user": {"email": e}}))

    add("partial", "part before the @", "email", J({"v": e.split("@")[0]}))
    add("partial", "first name only", "name", J({"v": first}))
    add("partial", "last name only", "name", J({"v": last}))
    add("partial", "masked email", "email", J({"v": e[:3] + "*****" + e.split("@")[0][-2:] + "@example.com"}))
    add("partial", "masked phone, last 4", "phone", J({"v": "XXXXXX" + d[-4:]}))
    add("partial", "SHA-256 cut to 16 characters", "email", J({"v": sha(e)[:16]}))
    add("partial", "SHA-256 cut to 32 characters", "phone", J({"v": sha("91" + d)[:32]}))

    # Things that must NOT match, and known blind spots.
    other = "someone.else@example.com"
    add("control", "another person's email", "email", J({"v": other}), expect=False)
    add("control", "another person's hash", "email", J({"v": sha(other)}), expect=False)
    add("control", "a longer number that contains the phone", "phone", J({"v": "77" + d + "31"}), expect=False)
    add("control", "four digits that are not marked as a phone", "phone", J({"price": d[-4:]}), expect=False)
    add("blind spot", "salted SHA-256", "email", J({"v": sha("secret-salt" + e)}), expect=False)
    add("blind spot", "bzip2 body", "email", bz2.compress(e.encode()), expect=False)
    return rows

json.dump([vectors(p) for p in json.load(sys.stdin)], sys.stdout)
