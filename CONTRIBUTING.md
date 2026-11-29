# Contributing to Marquill

Thanks for helping. Marquill is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). Start with [AGENTS.md](AGENTS.md); it explains how the apps fit together and how to run the checks.

## Contributor License Agreement

Before we can merge a pull request, you need to agree to the Contributor License Agreement below. To agree, tick the CLA box in the pull request template. Ticking it is a legal statement, so read the agreement first. You only need to agree once, and that covers all your future contributions to this repository.

### Marquill Individual Contributor License Agreement

"We" and "us" means Christopher Pam, the maintainer of Marquill, and any successor that takes over the Marquill project. "You" means the person who submits a Contribution. A "Contribution" is any code, documentation, or other material you submit to this repository, through a pull request, a patch, or any other way.

1. **Copyright license.** You give us and the people who receive software we distribute a perpetual, worldwide, non-exclusive, royalty-free, irrevocable copyright license to reproduce, prepare derivative works of, publicly display, publicly perform, sublicense, and distribute your Contributions and derivative works of them. This includes the right to distribute them under licenses other than the AGPL-3.0, including proprietary licenses.
2. **Patent license.** You give us and the people who receive software we distribute a perpetual, worldwide, non-exclusive, royalty-free, irrevocable patent license to make, use, sell, offer for sale, import, and otherwise transfer your Contributions, for any patent claims you can license that your Contribution alone, or combined with the project, would infringe.
3. **You keep your rights.** You keep the copyright in your Contributions. This agreement is a license, not an assignment, and you remain free to use your Contributions any way you like.
4. **You are allowed to contribute.** Each Contribution is your original work, or you have the right to submit it under this agreement. If your employer has rights in what you create, you have their permission to contribute, or they have waived those rights. You will tell us if any of this stops being true.
5. **Third-party material.** If a Contribution includes material you did not write, you identify it in the pull request, along with its license and source.
6. **No warranty.** You provide your Contributions "as is", without warranties or conditions of any kind, and you are not expected to provide support for them.

## Pull requests

- Keep a change inside one app unless it changes a contract between apps (see AGENTS.md).
- Run `bun run check` before opening the pull request.
- Never commit env files, credentials, or tokens. Each app's keys are documented in its `AGENTS.md` or `.env.example`.

## Trademarks

The AGPL covers the code. It does not grant rights to the Marquill name, the Mark character, or the Marquill logos. If you run a modified version for others, give it a different name and branding.
