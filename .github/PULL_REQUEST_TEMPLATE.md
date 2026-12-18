## Summary

Describe what changed and why.

## Changes Made

- Backend / Tools:
- Frontend UI / Features:
- Docs / Config:

## Checklist

- [ ] No secrets, `.env` files, or credentials are committed.
- [ ] Backend follows modular boundaries (`router.py` thin, `service.py` logic, reusable helpers in `Backend/app/common/`, pure tools in `Backend/app/tools/`).
- [ ] Frontend composes strictly from `Frontend/src/components/ui/` (no raw `<button>`, `<input>`, `<select>`, `<textarea>`, browser `confirm()`, or emojis in features/shared).
- [ ] Ran Backend checks (`ruff check app tests` and `pytest -v`).
- [ ] Ran Frontend checks (`npm run typecheck` and `npm run build`).
