import useScrollActiveItemIntoView from "@/hooks/useScrollActiveItemIntoView";
import Workspace from "@/models/workspace";
import paths from "@/utils/paths";
import showToast from "@/utils/toast";
import {
  ArrowCounterClockwise,
  DotsThree,
  PencilSimple,
  Trash,
  X,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams } from "react-router-dom";

const THREAD_CALLOUT_DETAIL_WIDTH = 26;
export default function ThreadItem({
  idx,
  activeIdx,
  isActive,
  workspace,
  thread,
  onRemove,
  toggleMarkForDeletion,
  hasNext,
  ctrlPressed = false,
}) {
  const { slug: urlSlug, threadSlug = null } = useParams();
  const workspaceSlug = workspace?.slug ?? urlSlug;
  const optionsContainer = useRef(null);
  const [showOptions, setShowOptions] = useState(false);
  const linkTo = thread.virtual
    ? "/"
    : !thread.slug
      ? paths.workspace.chat(workspaceSlug)
      : paths.workspace.thread(workspaceSlug, thread.slug);

  const { ref } = useScrollActiveItemIntoView({
    isActive,
    behavior: "instant",
    block: "center",
  });
  return (
    <div
      className="w-full min-w-0 relative flex h-[38px] items-center border-none rounded-lg"
      role="listitem"
    >
      {/* Curved line Element and leader if required */}
      <div
        style={{ width: THREAD_CALLOUT_DETAIL_WIDTH / 2 }}
        className={`${
          isActive
            ? "border-l-2 border-b-2 border-white light:border-blue-800 z-[2]"
            : "border-l border-b border-zinc-500 light:border-slate-400 z-[1]"
        } h-[50%] absolute top-0 left-3 rounded-bl-lg`}
      ></div>
      {/* Downstroke border for next item */}
      {hasNext && (
        <div
          style={{ width: THREAD_CALLOUT_DETAIL_WIDTH / 2 }}
          className={`${
            idx <= activeIdx && !isActive
              ? "border-l-2 border-white light:border-blue-800 z-[2]"
              : "border-l border-zinc-500 light:border-slate-400 z-[1]"
          } h-[100%] absolute top-0 left-3`}
        ></div>
      )}

      {/* Curved line inline placeholder for spacing - not visible */}
      <div
        style={{ width: THREAD_CALLOUT_DETAIL_WIDTH + 8 }}
        className="h-full shrink-0"
      />
      <div
        className={`flex min-w-0 flex-1 items-center gap-0 pr-2 overflow-hidden group/thread relative ${isActive ? "bg-[var(--theme-sidebar-thread-selected)] light:bg-blue-200" : "hover:bg-theme-sidebar-subitem-hover light:hover:bg-slate-300"} rounded-[4px]`}
      >
        {thread.deleted ? (
          <div className="w-full min-w-0 flex justify-between overflow-hidden">
            <div className="min-w-0 flex-1 pl-2 py-1 overflow-hidden">
              <p
                className={`text-left text-sm text-slate-400/50 light:text-slate-500 italic`}
              >
                deleted thread
              </p>
            </div>
            {ctrlPressed && (
              <button
                type="button"
                className="border-none shrink-0"
                onClick={() => toggleMarkForDeletion(thread.id)}
              >
                <ArrowCounterClockwise
                  className="text-zinc-300 hover:text-white light:text-theme-text-secondary hover:light:text-theme-text-primary"
                  size={18}
                />
              </button>
            )}
          </div>
        ) : (
          <Link
            ref={ref}
            to={linkTo}
            data-tooltip-id="workspace-thread-name"
            data-tooltip-content={thread.name}
            className="block min-w-0 flex-1 basis-0 pl-2 py-1 overflow-hidden"
            aria-current={isActive ? "page" : ""}
          >
            <p
              className={`block w-full min-w-0 overflow-hidden text-left text-sm truncate ${
                isActive
                  ? "font-semibold text-theme-text-primary light:text-blue-900"
                  : "text-theme-text-primary font-medium light:text-slate-800"
              }`}
            >
              {thread.name}
            </p>
          </Link>
        )}
        {!!thread.slug && !thread.deleted && !thread.virtual && (
          <div ref={optionsContainer} className="flex shrink-0 items-center">
            {" "}
            {/* Added flex and items-center */}
            {ctrlPressed ? (
              <button
                type="button"
                className="border-none"
                onClick={() => toggleMarkForDeletion(thread.id)}
              >
                <X
                  className="text-zinc-300 light:text-theme-text-secondary hover:text-white hover:light:text-theme-text-primary"
                  weight="bold"
                  size={18}
                />
              </button>
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center md:invisible md:group-hover/thread:visible md:group-focus-within/thread:visible">
                <button
                  type="button"
                  className="flex h-8 w-8 items-center justify-center rounded-md border-none hover:bg-white/10 light:hover:bg-slate-300"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setShowOptions((visible) => !visible);
                  }}
                  aria-label="Thread options"
                  aria-haspopup="menu"
                  aria-expanded={showOptions}
                >
                  <DotsThree
                    className="text-slate-300 light:text-theme-text-secondary hover:text-white hover:light:text-theme-text-primary"
                    size={25}
                  />
                </button>
              </div>
            )}
            {showOptions && (
              <OptionsMenu
                containerRef={optionsContainer}
                workspace={workspace}
                thread={thread}
                onRemove={onRemove}
                close={() => setShowOptions(false)}
                currentThreadSlug={threadSlug}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function OptionsMenu({
  containerRef,
  workspace,
  thread,
  onRemove,
  close,
  currentThreadSlug,
}) {
  const navigate = useNavigate();
  const menuRef = useRef(null);
  const renameDialogRef = useRef(null);
  const renameInputRef = useRef(null);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(thread.name || "");
  const [saving, setSaving] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);

  useEffect(() => {
    if (!renaming) return;
    const timer = window.setTimeout(() => renameInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [renaming]);

  useEffect(() => {
    const updateMenuPosition = () => {
      const anchor = containerRef.current?.getBoundingClientRect();
      if (!anchor) return;

      const width = Math.min(210, Math.max(160, window.innerWidth - 16));
      const height = menuRef.current?.getBoundingClientRect().height ?? 96;
      const maxLeft = Math.max(8, window.innerWidth - width - 8);
      const left = Math.min(maxLeft, Math.max(8, anchor.right - width));
      const below = anchor.bottom + 5;
      const top =
        below + height <= window.innerHeight - 8
          ? below
          : Math.max(8, anchor.top - height - 5);

      setMenuPosition({ top, left, width });
    };

    updateMenuPosition();
    const frame = window.requestAnimationFrame(updateMenuPosition);
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [containerRef]);

  useEffect(() => {
    const outsideClick = (event) => {
      const target = event.target;
      if (
        menuRef.current?.contains(target) ||
        containerRef.current?.contains(target) ||
        renameDialogRef.current?.contains(target)
      ) {
        return;
      }
      close();
    };

    const keyHandler = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (renaming) setRenaming(false);
      else close();
    };

    window.document.addEventListener("pointerdown", outsideClick, true);
    window.document.addEventListener("keydown", keyHandler);
    return () => {
      window.document.removeEventListener("pointerdown", outsideClick, true);
      window.document.removeEventListener("keydown", keyHandler);
    };
  }, [close, containerRef, renaming]);

  const beginRename = () => {
    setNewName(thread.name || "");
    setRenaming(true);
  };

  const renameThread = async (event) => {
    event.preventDefault();
    const name = newName.trim();
    if (!name) {
      showToast("Enter a conversation name.", "error", { clear: true });
      renameInputRef.current?.focus();
      return;
    }
    if (name === thread.name) {
      setRenaming(false);
      close();
      return;
    }

    setSaving(true);
    try {
      const result = await Workspace.threads.update(
        workspace.slug,
        thread.slug,
        { name }
      );
      if (result?.message || result?.error) {
        showToast(
          `Conversation could not be renamed: ${result.message || result.error}`,
          "error",
          { clear: true }
        );
        return;
      }

      window.dispatchEvent(
        new CustomEvent("renameThread", {
          detail: { threadSlug: thread.slug, newName: name },
        })
      );
      showToast("Conversation renamed successfully.", "success", {
        clear: true,
      });
      setRenaming(false);
      close();
    } catch (error) {
      showToast(
        `Conversation could not be renamed: ${error.message || "Unknown error"}`,
        "error",
        { clear: true }
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (
      !window.confirm(
        "Are you sure you want to delete this conversation? All of its chats will be deleted. You cannot undo this."
      )
    )
      return;

    try {
      const success = await Workspace.threads.delete(workspace.slug, thread.slug);
      if (!success) {
        showToast("Conversation could not be deleted!", "error", { clear: true });
        return;
      }

      showToast("Conversation deleted successfully!", "success", { clear: true });
      onRemove(thread.id);
      if (currentThreadSlug === thread.slug) {
        navigate(paths.workspace.chat(workspace.slug));
      }
    } catch (error) {
      showToast(
        `Conversation could not be deleted: ${error.message || "Unknown error"}`,
        "error",
        { clear: true }
      );
    }
  };

  return (
    <>
      {menuPosition &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Conversation options"
            style={{
              position: "fixed",
              top: menuPosition.top,
              left: menuPosition.left,
              width: menuPosition.width,
              zIndex: 1000,
            }}
            className="bg-zinc-900 light:bg-theme-bg-sidebar light:border-[1px] light:border-theme-sidebar-border rounded-lg p-1 shadow-xl"
          >
        <button
          onClick={beginRename}
          type="button"
          className="w-full rounded-md flex items-center p-2 gap-x-2 hover:bg-slate-500/20 text-slate-300 light:text-theme-text-primary"
        >
          <PencilSimple size={18} />
          <p className="text-sm">Rename</p>
        </button>
        <button
          onClick={handleDelete}
          type="button"
          className="w-full rounded-md flex items-center p-2 gap-x-2 hover:bg-red-500/20 text-slate-300 light:text-theme-text-primary hover:text-red-100"
        >
          <Trash size={18} />
          <p className="text-sm">Delete Conversation</p>
        </button>
          </div>,
          document.body
        )}
      {renaming &&
        createPortal(
          <div
            className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/65 p-4"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget && !saving)
                setRenaming(false);
            }}
          >
            <form
              ref={renameDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="atlas-rename-conversation-title"
              onSubmit={renameThread}
              className="w-full max-w-md rounded-2xl border border-white/10 bg-zinc-900 light:bg-white p-5 shadow-2xl"
            >
              <h2
                id="atlas-rename-conversation-title"
                className="text-base font-semibold text-white light:text-slate-900"
              >
                Rename conversation
              </h2>
              <label
                htmlFor="atlas-rename-conversation-input"
                className="mt-4 mb-2 block text-sm text-slate-300 light:text-slate-700"
              >
                Conversation name
              </label>
              <input
                ref={renameInputRef}
                id="atlas-rename-conversation-input"
                type="text"
                value={newName}
                maxLength={200}
                autoComplete="off"
                onChange={(event) => setNewName(event.target.value)}
                disabled={saving}
                className="w-full rounded-lg border border-white/15 bg-zinc-800 light:bg-slate-100 px-3 py-2.5 text-sm text-white light:text-slate-900 outline-none focus:border-sky-400"
              />
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setRenaming(false)}
                  className="rounded-lg px-4 py-2 text-sm text-slate-300 light:text-slate-700 hover:bg-white/10 light:hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !newName.trim()}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </>
  );
}
