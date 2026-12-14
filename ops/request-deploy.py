"""Sign the deployment request with the existing Actions SSH credential."""
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import urllib.error
import urllib.request


def rewrap_pem(text):
    """Put a PEM/OpenSSH key back into canonical line layout."""
    match = re.match(r"^\s*(-----BEGIN [^-]+-----)\s*(.*?)\s*(-----END [^-]+-----)\s*$",
                     text, re.S)
    if not match:
        return None
    header, body, footer = match.groups()
    body = re.sub(r"\s+", "", body)
    if not body:
        return None
    lines = [body[i:i + 64] for i in range(0, len(body), 64)]
    return header + "\n" + "\n".join(lines) + "\n" + footer + "\n"


def key_candidates(secret):
    """Yield plausible private-key texts from a secret that may be mangled.

    GitHub secrets are often pasted from JSON or a terminal, so the value can
    arrive with literal backslash-n, CRLF, surrounding quotes, or with the whole
    file base64 encoded. Each form is tried in turn instead of assuming one.
    """
    text = secret.replace("\r\n", "\n").replace("\r", "\n")
    forms = []

    def add(value):
        if value is None:
            return
        value = value.strip()
        if value and value not in forms:
            forms.append(value)

    add(text)
    add(text.strip().strip('"').strip("'"))
    add(text.replace("\\n", "\n"))
    add(text.strip().strip('"').strip("'").replace("\\n", "\n"))

    for value in list(forms):
        if "-----BEGIN" in value:
            add(rewrap_pem(value))

    if "-----BEGIN" not in text:
        compact = re.sub(r"\s+", "", text.strip().strip('"').strip("'"))
        try:
            decoded = base64.b64decode(compact, validate=True).decode()
        except Exception:
            decoded = None
        if decoded and "-----BEGIN" in decoded:
            add(decoded)
            add(rewrap_pem(decoded))

    return forms


def load_private_key(secret, directory):
    """Write the first candidate that ssh-keygen can actually parse."""
    tried = []
    for index, candidate in enumerate(key_candidates(secret)):
        path = Path(directory) / ("key%d" % index)
        path.write_text(candidate if candidate.endswith("\n") else candidate + "\n")
        path.chmod(0o600)
        derived = subprocess.run(["ssh-keygen", "-y", "-f", str(path)],
                                 capture_output=True, text=True)
        if derived.returncode == 0:
            Path(str(path) + ".pub").write_text(derived.stdout)
            return path
        tried.append(derived.stderr.strip())
    raise RuntimeError(
        "The SSH_PRIVATE_KEY secret is not a usable private key in any of "
        + str(len(tried)) + " normalisation attempts: " + " | ".join(tried[:3])
        + " -- regenerate the key pair and store the private key again.")


def verify_shopero_case_study(sha):
    """Allow the public route a short propagation window after atomic deploy."""
    expected = '<link rel="canonical" href="https://flowsee.ir/projects/shopero">'
    last_error = None
    for attempt in range(6):
        url = "https://flowsee.ir/projects/shopero?deploy-check=" + sha + "-" + str(attempt)
        request = urllib.request.Request(url, headers={"Cache-Control": "no-cache"})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                page = response.read().decode()
            if expected in page:
                return
            last_error = RuntimeError("response did not contain the expected canonical URL")
        except urllib.error.HTTPError as error:
            if error.code not in (404, 502, 503, 504):
                raise
            last_error = error
        if attempt < 5:
            time.sleep(5)
    raise RuntimeError("Shopero case study was not available after deployment: " + str(last_error))


def main():
    sha = os.environ["GITHUB_SHA"]
    payload = json.dumps({
        "repository": os.environ["GITHUB_REPOSITORY"],
        "ref": os.environ["GITHUB_REF"],
        "sha": sha,
        "issued_at": int(time.time()),
    }, sort_keys=True).encode()
    with tempfile.TemporaryDirectory() as directory:
        key = load_private_key(os.environ.pop("SSH_PRIVATE_KEY"), directory)
        message = Path(directory) / "request"
        message.write_bytes(payload)
        signing = subprocess.run(["ssh-keygen", "-Y", "sign", "-f", str(key), "-n",
                                  "flowsee-deploy", str(message)], capture_output=True, text=True)
        if signing.returncode:
            raise RuntimeError("ssh-keygen could not sign the deployment request: "
                               + signing.stderr.strip())
        signature = base64.b64encode(Path(str(message) + ".sig").read_bytes()).decode()
        request = urllib.request.Request("https://flowsee.ir/github-webhook", data=payload,
            headers={"Content-Type": "application/json", "X-Flowsee-Signature": signature})
        with urllib.request.urlopen(request, timeout=660) as response:
            result = json.load(response)
        if result.get("sha") != sha:
            raise RuntimeError("Server did not publish the requested commit")
    with urllib.request.urlopen("https://flowsee.ir/deployment.txt?sha=" + sha, timeout=30) as response:
        if response.read().decode().strip() != sha:
            raise RuntimeError("Public site does not match the requested commit")
    verify_shopero_case_study(sha)
    print("Verified deployment: " + sha + " https://flowsee.ir")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        summary.write("### Published successfully\n\nhttps://flowsee.ir\n\nCommit: " + sha + "\n")


if __name__ == "__main__":
    main()
