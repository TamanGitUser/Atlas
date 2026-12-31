import React, { useEffect, useRef, useState } from "react";
import { House, List } from "@phosphor-icons/react";
import NewWorkspaceModal, {
  useNewWorkspaceModal,
} from "../Modals/NewWorkspace";
import ActiveWorkspaces from "./ActiveWorkspaces";
import useLogo from "@/hooks/useLogo";
import useUser from "@/hooks/useUser";
import Footer from "../Footer";
import SettingsButton, { settingsEntryPath } from "../SettingsButton";
import { Link } from "react-router-dom";
import paths from "@/utils/paths";
import { useSidebarToggle, ToggleSidebarButton } from "./SidebarToggle";
import SearchBox from "./SearchBox";
import { Tooltip } from "react-tooltip";
import { createPortal } from "react-dom";

export default function Sidebar() {
  const { user } = useUser();
  const { showSidebar, setShowSidebar, canToggleSidebar } = useSidebarToggle();
  const [isResizing, setIsResizing] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const stored = Number(window.localStorage.getItem("atlas_sidebar_width"));
    return Number.isFinite(stored) && stored >= 270 && stored <= 520 ? stored : 292;
  });
  const resizeState = useRef(null);
  const {
    showing: showingNewWsModal,
    showModal: showNewWsModal,
    hideModal: hideNewWsModal,
  } = useNewWorkspaceModal();

  function resizeSidebar(event) {
    if (!resizeState.current) return;
    const nextWidth = Math.max(
      270,
      Math.min(520, resizeState.current.width + event.clientX - resizeState.current.x)
    );
    setSidebarWidth(nextWidth);
    window.localStorage.setItem("atlas_sidebar_width", String(Math.round(nextWidth)));
  }

  function stopResizing() {
    resizeState.current = null;
    setIsResizing(false);
  }

  return (
    <>
      <div
        style={{
          width: showSidebar ? `${sidebarWidth}px` : "0px",
          paddingInlineStart: showSidebar ? "0px" : "16px",
          transition: isResizing ? "none" : "width 180ms ease",
        }}
        className="relative shrink-0 h-full"
      >
        {canToggleSidebar && (
          <ToggleSidebarButton
            showSidebar={showSidebar}
            setShowSidebar={setShowSidebar}
          />
        )}
        <div className="overflow-hidden h-full" style={{ width: sidebarWidth }}>
          <div className="flex shrink-0 w-full justify-center my-[18px]">
            <div className="flex w-full items-center justify-start px-[18px]">
              <Link
                to={paths.home()}
                aria-label="Home"
                title="Home"
                className="flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-theme-text-secondary hover:text-theme-text-primary hover:bg-theme-sidebar-item-hover"
                >
                  <House size={24} weight="regular" />
                  <span className="text-sm font-medium">Home</span>
              </Link>
            </div>
          </div>
          <div
            className="relative m-[16px] rounded-[16px] bg-zinc-925 light:bg-slate-200 border-[2px] border-theme-sidebar-border light:border-none min-w-[238px] p-[10px] h-[calc(100%-76px)]"
            style={{ width: `calc(${sidebarWidth}px - 32px)` }}
          >
            <div className="flex flex-col h-full overflow-hidden">
              <div className="flex-grow flex flex-col min-w-0 min-h-0">
                <div className="relative h-[calc(100%-60px)] flex flex-col w-full justify-between pt-[10px] overflow-y-scroll no-scroll">
                  <div className="flex flex-col gap-y-[14px]">
                    <SearchBox user={user} showNewWsModal={showNewWsModal} />
                    <ActiveWorkspaces />
                  </div>
                </div>
                <div className="absolute bottom-0 left-0 right-0 pb-3 rounded-b-[16px] bg-zinc-925 light:bg-slate-200 bg-opacity-80 backdrop-filter backdrop-blur-md z-10">
                  <Footer />
                </div>
              </div>
            </div>
          </div>
        </div>
        {showSidebar && (
          <div
            role="separator"
            aria-label="Resize sidebar"
            aria-orientation="vertical"
            aria-valuemin={270}
            aria-valuemax={520}
            aria-valuenow={Math.round(sidebarWidth)}
            tabIndex={0}
            className="absolute top-0 bottom-0 right-[-3px] z-30 w-[7px] cursor-ew-resize touch-none hover:bg-sky-400/30 active:bg-sky-400/50"
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              resizeState.current = { x: event.clientX, width: sidebarWidth };
              setIsResizing(true);
            }}
            onPointerMove={resizeSidebar}
            onPointerUp={stopResizing}
            onPointerCancel={stopResizing}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const delta = event.key === "ArrowRight" ? 12 : -12;
              setSidebarWidth((width) => {
                const nextWidth = Math.max(270, Math.min(520, width + delta));
                window.localStorage.setItem("atlas_sidebar_width", String(nextWidth));
                return nextWidth;
              });
            }}
          />
        )}
        {showingNewWsModal && <NewWorkspaceModal hideModal={hideNewWsModal} />}
      </div>
      <WorkspaceAndThreadTooltips />
    </>
  );
}

export function SidebarMobileHeader() {
  const { logo } = useLogo();
  const sidebarRef = useRef(null);
  const [showSidebar, setShowSidebar] = useState(false);
  const [showBgOverlay, setShowBgOverlay] = useState(false);
  const {
    showing: showingNewWsModal,
    showModal: showNewWsModal,
    hideModal: hideNewWsModal,
  } = useNewWorkspaceModal();
  const { user } = useUser();

  useEffect(() => {
    // Darkens the rest of the screen
    // when sidebar is open.
    function handleBg() {
      if (showSidebar) {
        setTimeout(() => {
          setShowBgOverlay(true);
        }, 300);
      } else {
        setShowBgOverlay(false);
      }
    }
    handleBg();
  }, [showSidebar]);

  return (
    <>
      <div
        aria-label="Show sidebar"
        className="fixed top-0 left-0 right-0 z-10 flex justify-between items-center px-4 py-2 bg-zinc-925 light:bg-white text-slate-200 shadow-lg h-20"
      >
        <button
          onClick={() => setShowSidebar(true)}
          className="rounded-md p-2 flex items-center justify-center text-theme-text-secondary"
        >
          <List className="h-6 w-6" />
        </button>
        <div className="flex items-center justify-center flex-grow">
          <img
            src={logo}
            alt="Logo"
            className="block mx-auto h-16 w-auto"
            style={{ maxHeight: "72px", objectFit: "contain" }}
          />
        </div>
        <div className="w-12"></div>
      </div>
      <div
        style={{
          transform: showSidebar ? `translateX(0vw)` : `translateX(-100vw)`,
        }}
        className={`z-99 fixed top-0 left-0 transition-all duration-500 w-[100vw] h-[100vh] supports-[height:100dvh]:h-[100dvh]`}
      >
        <div
          className={`${
            showBgOverlay
              ? "transition-all opacity-1"
              : "transition-none opacity-0"
          }  duration-500 fixed top-0 left-0 bg-theme-bg-secondary bg-opacity-75 w-screen h-[100vh] supports-[height:100dvh]:h-[100dvh]`}
          onClick={() => setShowSidebar(false)}
        />
        <div
          ref={sidebarRef}
          className="relative h-[100vh] supports-[height:100dvh]:h-[100dvh] fixed top-0 left-0  rounded-r-[26px] bg-zinc-925 light:bg-slate-200 w-[80%] p-[18px] "
        >
          <div className="w-full h-full flex flex-col overflow-x-hidden items-between">
            {/* Header Information */}
            <div className="flex w-full items-center justify-between gap-x-4">
              <div className="flex shrink-1 w-fit items-center justify-start">
                <Link
                  to={paths.home()}
                  aria-label="Home"
                  title="Home"
                  className="flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-theme-text-secondary hover:text-theme-text-primary hover:bg-theme-sidebar-item-hover"
                >
                  <House size={24} weight="regular" />
                  <span className="text-sm font-medium">Home</span>
                </Link>
              </div>
              {!!settingsEntryPath(user) && (
                <div className="flex gap-x-2 items-center text-slate-500 shink-0">
                  <SettingsButton />
                </div>
              )}
            </div>

            {/* Primary Body */}
            <div className="h-full min-h-0 flex flex-col w-full justify-between pt-4 ">
              <div className="relative h-[calc(100%-60px)] flex flex-col w-full overflow-y-scroll no-scroll">
                <div className="flex flex-col gap-y-4">
                  <SearchBox user={user} showNewWsModal={showNewWsModal} />
                  <ActiveWorkspaces />
                </div>
              </div>
              <div className="z-99 absolute bottom-0 left-0 right-0 pt-2 pb-6 rounded-br-[26px] bg-zinc-925/80 light:bg-slate-200/80 backdrop-filter backdrop-blur-md">
                <Footer />
              </div>
            </div>
          </div>
        </div>
        {showingNewWsModal && <NewWorkspaceModal hideModal={hideNewWsModal} />}
      </div>
    </>
  );
}

function WorkspaceAndThreadTooltips() {
  return createPortal(
    <React.Fragment>
      <Tooltip
        id="workspace-name"
        place="right"
        delayShow={800}
        className="tooltip !text-xs z-99"
      />
      <Tooltip
        id="workspace-thread-name"
        place="right"
        delayShow={800}
        className="tooltip !text-xs z-99"
      />
      <Tooltip
        id="upload-workspace"
        place="top"
        delayShow={300}
        className="tooltip !text-xs z-99"
      />
      <Tooltip
        id="gear-workspace"
        place="top"
        delayShow={300}
        className="tooltip !text-xs z-99"
      />
    </React.Fragment>,
    document.body
  );
}
