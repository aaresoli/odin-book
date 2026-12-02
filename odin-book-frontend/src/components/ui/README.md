# Odin Book UI primitives

Small, accessible, presentational building blocks. They hold no data-fetching
logic. Use them instead of hand-rolled markup so focus, contrast and naming stay
consistent.

## Tokens (`src/index.css` + `tailwind.config.js`)

All colours are CSS variables exposed as Tailwind colours. Never hard-code a hex
value in a component.

| Token                                                                                       | Use                                                   |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `bg-black` / `bg-bg`                                                                        | page background                                       |
| `text-fg`                                                                                   | body text (#E7E9EA, 17:1)                             |
| `text-muted`                                                                                | secondary text (#8B98A5, ≥5.4:1 on every surface)     |
| `bg-surface` / `bg-surface-hover` / `bg-surface-raised`                                     | hover rows, menus, chips/search                       |
| `border-border`                                                                             | dividers and card outlines (the only border tone)     |
| `border-border-strong`                                                                      | input boundaries (3.3:1, WCAG 1.4.11)                 |
| `bg-accent` + `text-accent-fg`                                                              | brand gold fills. **Always use dark text on accent.** |
| `text-accent`, `bg-accent-soft`                                                             | accent text/icons and their hover halo                |
| `like`, `like-soft`, `repost`, `repost-soft`, `danger`, `danger-soft`, `success`, `warning` | semantic states                                       |

The accent is one token (`--color-accent`, `--color-accent-fg`). Change it in one place to rebrand.

Component classes in `index.css`, for markup that can't use a component:

- `btn-primary`, `btn-contrast`, `btn-secondary`, `btn-danger`: buttons.
- `field`: a text input with a 3:1 border. It turns red when `aria-invalid="true"`.
- `link-inline`: an underlined accent link inside running text. Colour alone isn't enough here (WCAG 1.4.1).
- `card`, `divider`.

The old `x-*`, `btn-blue`, `gray-secondary`, `post-hover`… names no longer exist.

Focus uses one global `:focus-visible` ring (2px accent outline). Don't add
`focus:outline-none` unless you replace it with an equally visible state.

Motion: use the `animate-*` utilities. A global `prefers-reduced-motion` rule
reduces every animation and transition to about 1ms, so don't add JS animation libraries.

## Components

### `Button` (`Button.tsx`) / `buttonClasses()` (`buttonClasses.ts`)

```tsx
<Button>Post</Button>                                  // primary (gold)
<Button variant="contrast" size="sm">Follow</Button>   // white pill
<Button variant="secondary" block>Cancel</Button>
<Button variant="danger" loading loadingText="Deleting">Delete</Button>
<Link to="/home" className={buttonClasses({ size: "lg" })}>Go to Home</Link>
```

Variants: `primary | contrast | secondary | ghost | danger`. Sizes: `sm | md | lg`.
`loading` disables the button, sets `aria-busy` and shows a spinner.

### `IconButton`

```tsx
<IconButton label="Bookmark" icon={<Bookmark size={18} />} tone="accent" size="md" aria-pressed={saved} />
```

`label` is required. It becomes the accessible name and the tooltip. Sizes are 32, 36 and 44px.
Tones: `default | accent | like | repost | danger`.

### `Modal`

```tsx
<Modal
  open={open}
  onOpenChange={setOpen}
  title="New post"
  maxWidth="sm:max-w-xl"
  mobile="fullscreen"
  initialFocusRef={textareaRef}
  headerActions={<Button size="sm">Save</Button>}
  onEscapeKeyDown={(e) => {
    if (pickerOpen) {
      e.preventDefault();
      closePicker();
    }
  }}
>
  …
</Modal>
```

- `title` is required, because it's the accessible name. Pass `hideTitle` to hide it visually.
- Without `initialFocusRef`, focus goes to the first `[data-autofocus]`, `textarea` or `input`, then to the first control. It never goes to Close.
- On close, focus returns to the opener. Use `returnFocusRef` when the opener unmounts, for example a menu item.
- Phone layouts: `mobile="sheet"` (the default) docks to the bottom, `"fullscreen"` is for composers and long forms, and `"center"` keeps a small card.
- For a dirty form, intercept `onEscapeKeyDown` and `onInteractOutside` and confirm with `ConfirmDialog`.

### `ConfirmDialog`

```tsx
<ConfirmDialog
  open={open}
  onOpenChange={setOpen}
  title="Delete post?"
  description="This can't be undone. It will be removed from your profile, timelines and search."
  confirmLabel="Delete"
  tone="danger"
  loading={isPending}
  onConfirm={remove}
/>
```

Uses `role="alertdialog"`. Focus starts on Cancel. Use it for delete, block, discard-draft and log-out-everywhere.

### `EmptyState` / `ErrorState`

```tsx
if (query.isError)
  return <ErrorState title="Couldn't load posts." onRetry={() => query.refetch()} retrying={query.isRefetching} />;
if (query.isSuccess && posts.length === 0)
  return (
    <EmptyState
      icon={<Bookmark size={26} />}
      title="Save posts for later"
      description="Tap the bookmark on any post to find it here."
    />
  );
```

`ErrorState` renders `role="alert"`. Pass `compact` for sidebar widgets. Never render the empty state while the query is in error.

### `Time` (`Time.tsx`) / `useNow` / `formatRelativeShort` / `formatAbsolute` (`timeFormat.ts`)

```tsx
<Link to={postLink} className="hover:underline">
  <Time value={post.createdAt} />
</Link>
```

Renders `<time dateTime title aria-label>` with "now / 42s / 5m / 3h / Nov 27" text, refreshed every minute.

### `Skeleton`

`<Skeleton className="h-10 w-10 rounded-full" />` gives a neutral pulse block. `LoadingSkeleton.tsx` has feed and profile skeletons built from it. Wrap custom loaders in `aria-busy="true"`.

### `Switch`

`<Switch checked={on} onCheckedChange={setOn} label="Use keyboard shortcuts" description="…" />` renders `role="switch"` with a linked label and description.

### `PasswordInput`

A drop-in `<input type=password>` with a show/hide toggle. Its toggle names avoid the word "password", so label queries for the field stay unambiguous.

### `VisuallyHidden`

`<VisuallyHidden as="h1">Home</VisuallyHidden>` is for the page-level `<h1>` on pages without a visible title.

### `LogoMark` / `Wordmark` (`Logo.tsx`)

The original raven-on-an-open-book mark. Its colours come from the tokens. `<LogoMark size={32} title="Odin Book" />`
is labelled. Omit `title` for a decorative mark next to visible text. Static copies of the mark: `public/logo.svg`,
`favicon.ico`, `icon-*.png`, `apple-touch-icon.png` and `og-image.png`.

### `MediaLightbox`

The API is unchanged. The dialog code is code-split and fetched on first open.

## Page structure

`MainLayout` renders a skip link, then `header` (LeftSidebar, `nav[aria-label=Primary]`), then the single
`main#content`, then `aside[aria-label="Trends and suggestions"]`. Pages must:

- render a `<div>` or `<section>` root, **never** `<main>`;
- have exactly one `<h1>`. Use the visible page title, or `<VisuallyHidden as="h1">` (Home, Explore);
- set the title with `useTitle("Page")`, which appends "/ Odin Book".

## Keyboard shortcuts preference

`useShortcutsPreference()` returns `[enabled, setEnabled]` and is persisted in localStorage under
`odin_book:keyboard_shortcuts`. Use it for the Settings page toggle. `getShortcutsEnabled()` and
`setShortcutsEnabled()` read and write it outside React.
