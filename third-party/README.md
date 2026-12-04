# Third-party runtime components

The module includes the unmodified official `frida-inject-17.30.2-android-arm` release binary. The decompressed binary has SHA-256 `7b26a46fa67b45c0358f5ac2eaf68ad16ac24df40a357d4fe41975f43e52d3d6`. [Frida 17.30.2](https://github.com/frida/frida/releases/tag/17.30.2)

The upstream Core and Gum notices are included. [Frida Core source](https://github.com/frida/frida-core/tree/d5517205b0968c77e3862bdc5f5b45137b44dfa6) · [Frida Gum source](https://github.com/frida/frida-gum/tree/7bd5a7063fed334ca1073777cb6e7d506866ecb0)

The injection scripts bundle `frida-java-bridge` v7.1.0 under LGPL‑2.0 with the wxWindows 3.1 exception, as listed in the upstream package manifest. They also bundle the `buffer`, `base64-js` and `ieee754` dependencies, whose notices accompany the ZIP. [Java bridge source and manifest](https://github.com/frida-packages/frida-java-bridge/tree/v7.1.0)

`GNU-LIBRARY-GPL-2.0.txt` contains the license referred to in the notices. `frida-core-COPYING` contains the wxWindows 3.1 license and exception text. [GNU Library General Public License v2.0](https://www.gnu.org/licenses/old-licenses/lgpl-2.0.txt)
