import React, { useState, useEffect, useRef } from "react";
import * as I from "lucide-react";
import Modal from "./modal.jsx";

const size = (bytes) => {
  const unit = bytes ? Math.min(3, Math.floor(Math.log2(bytes) / 10)) : 0;
  const value = bytes / 1024 ** unit;
  return (
    (unit && value < 10 ? value.toFixed(1) : Math.round(value)) +
    " " +
    ["B", "KB", "MB", "GB"][unit]
  );
};

export default function Files({
  request,
  run,
  say,
  busy,
  serverId,
  initial = "",
}) {
  const [path, setPath] = useState(""),
    [items, setItems] = useState(null),
    [content, edit] = useState(""),
    [saved, setSaved] = useState(""),
    [selected, select] = useState([]),
    [dialog, show] = useState(null),
    [progress, setProgress] = useState(null),
    [dragging, drag] = useState(false);
  const files = useRef(),
    folder = useRef(),
    upload = useRef(),
    crlf = useRef(false);
  const dirty = !items && content !== saved;
  const parent = path.split("/").slice(0, -1).join("/");
  const join = (name) => (path ? path + "/" + name : name);

  async function load(next) {
    const result = await request("files", { path: next });
    if (!result) return;
    setItems(result.items ?? null);
    // Textareas use LF, so remember CRLF and restore it when saving.
    const text = result.content ?? "";
    crlf.current = text.includes("\r\n");
    edit(text.replace(/\r\n?/g, "\n"));
    setSaved(text.replace(/\r\n?/g, "\n"));
    select([]);
    show(null);
    setPath(next);
  }
  useEffect(() => {
    load(initial);
    return () => upload.current?.abort();
  }, []);
  useEffect(() => {
    if (!dirty && !progress) return;
    const warn = (e) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, !!progress]);

  function open(next) {
    if (dirty && !window.confirm("Discard your unsaved changes?")) return;
    load(next);
  }
  async function save() {
    const text = crlf.current ? content.replace(/\n/g, "\r\n") : content;
    if (await run("write", { path, content: text }, "Saved")) setSaved(content);
  }
  function download(paths) {
    const query = new URLSearchParams({ serverId });
    for (const p of paths) query.append("path", p);
    const link = document.createElement("a");
    link.href = "/api/download?" + query;
    link.download = "";
    link.click();
  }
  function send(file, target, overwrite, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      upload.current = xhr;
      const query = new URLSearchParams({ serverId, path: target });
      if (overwrite) query.set("overwrite", "1");
      xhr.open("PUT", "/api/upload?" + query);
      xhr.setRequestHeader("x-panel", "1");
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.upload.onprogress = (e) => onProgress(e.loaded);
      xhr.onload = () => {
        if (xhr.status === 200) return resolve();
        let message = "Upload failed";
        try {
          message = JSON.parse(xhr.responseText).error || message;
        } catch {}
        reject(Error(message));
      };
      xhr.onerror = () => reject(Error("Upload failed"));
      xhr.onabort = () => reject(Error("Upload cancelled"));
      xhr.send(file);
    });
  }
  async function add(list) {
    if (!list.length || progress) return;
    const queue = list.map((file) => ({
      file,
      name: file.webkitRelativePath || file.name,
    }));
    const existing = new Set(items.map((i) => i.name));
    const clashes = [
      ...new Set(
        queue.map((q) => q.name.split("/")[0]).filter((n) => existing.has(n)),
      ),
    ];
    if (
      clashes.length &&
      !window.confirm("Replace existing " + clashes.join(", ") + "?")
    )
      return;
    const total = queue.reduce((sum, q) => sum + q.file.size, 0);
    let done = 0;
    try {
      for (const [index, { file, name }] of queue.entries()) {
        const report = (loaded) =>
          setProgress({
            label: `${name} (${index + 1} of ${queue.length})`,
            percent: total ? Math.round(((done + loaded) / total) * 100) : 0,
          });
        report(0);
        await send(file, join(name), clashes.length > 0, report);
        done += file.size;
      }
      say(queue.length > 1 ? queue.length + " files uploaded" : "Uploaded");
    } catch (e) {
      say(e.message);
    }
    setProgress(null);
    load(path);
  }
  async function submit(e) {
    e.preventDefault();
    const value = e.target.elements.value?.value.trim();
    const { type, item, paths } = dialog;
    const ok =
      type === "delete"
        ? await run("delete", { paths }, "Deleted")
        : type === "rename"
          ? await run("rename", { path: join(item), to: value }, "Moved")
          : type === "folder"
            ? await run("mkdir", { path: join(value) }, "Folder created")
            : await run("write", {
                path: join(value),
                content: "",
                create: true,
              });
    if (ok) load(type === "file" ? join(value) : path);
  }

  const titles = {
    file: "New file",
    folder: "New folder",
    rename: "Rename or move",
    delete: "Delete",
  };
  const picked = selected.map(join);
  const pickFiles = (e) => {
    add([...e.target.files]);
    e.target.value = "";
  };

  return (
    <section
      className={"files" + (dragging ? " dragging" : "")}
      onDragOver={(e) => {
        if (!items || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        drag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) drag(false);
      }}
      onDrop={(e) => {
        if (!items || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        drag(false);
        const entries = [...e.dataTransfer.items].map((i) =>
          i.webkitGetAsEntry?.(),
        );
        if (entries.some((entry) => entry?.isDirectory))
          return say("Use Upload folder to add folders");
        add([...e.dataTransfer.files]);
      }}
    >
      <header>
        {path && (
          <button className="icon" title="Back" onClick={() => open(parent)}>
            <I.ArrowLeft />
          </button>
        )}
        <div className="crumbs" aria-label="Folder path">
          <button className="link" onClick={() => open("")}>
            root
          </button>
          {path
            .split("/")
            .filter(Boolean)
            .map((part, index, parts) => (
              <React.Fragment key={index}>
                /
                <button
                  className="link"
                  onClick={() => open(parts.slice(0, index + 1).join("/"))}
                >
                  {part}
                </button>
              </React.Fragment>
            ))}
        </div>
        <div className="spacer" />
        {items ? (
          <>
            <button disabled={!!progress} onClick={() => files.current.click()}>
              <I.Upload />
              Upload files
            </button>
            <button
              disabled={!!progress}
              onClick={() => folder.current.click()}
            >
              <I.FolderUp />
              Upload folder
            </button>
            <button onClick={() => show({ type: "file" })}>
              <I.FilePlus />
              New file
            </button>
            <button onClick={() => show({ type: "folder" })}>
              <I.FolderPlus />
              New folder
            </button>
            <input
              ref={files}
              type="file"
              multiple
              hidden
              onChange={pickFiles}
            />
            <input
              ref={folder}
              type="file"
              webkitdirectory=""
              hidden
              onChange={pickFiles}
            />
          </>
        ) : (
          <>
            <button onClick={() => download([path])}>
              <I.Download />
              Download
            </button>
            <button
              className="primary"
              disabled={busy || !dirty}
              onClick={save}
            >
              Save file
            </button>
          </>
        )}
      </header>
      {progress && (
        <div className="tools" role="status">
          <span className="name">{progress.label}</span>
          <progress max="100" value={progress.percent} />
          {progress.percent}%
          <button onClick={() => upload.current.abort()}>Cancel</button>
        </div>
      )}
      {items && selected.length > 0 && (
        <div className="tools">
          {selected.length} selected
          <div className="spacer" />
          <button onClick={() => download(picked)}>
            <I.Download />
            Download
          </button>
          <button
            className="danger"
            onClick={() => show({ type: "delete", paths: picked })}
          >
            <I.Trash2 />
            Delete
          </button>
        </div>
      )}
      {items ? (
        <div className="body">
          {items.length > 0 && (
            <label className="fileRow">
              <input
                type="checkbox"
                checked={selected.length === items.length}
                onChange={(e) =>
                  select(e.target.checked ? items.map((i) => i.name) : [])
                }
              />
              Select all
            </label>
          )}
          {items.map((i) => (
            <div className="fileRow" key={i.name}>
              <input
                type="checkbox"
                aria-label={"Select " + i.name}
                checked={selected.includes(i.name)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...selected, i.name]
                      : selected.filter((n) => n !== i.name),
                  )
                }
              />
              <button className="file" onClick={() => open(join(i.name))}>
                {i.folder ? <I.Folder color="#edba75" /> : <I.FileText />}
                <span className="name">{i.name}</span>
              </button>
              <span className="detail">{i.folder ? "" : size(i.size)}</span>
              <span className="detail date">
                {new Date(i.modified).toLocaleDateString()}
              </span>
              <button
                className="icon"
                title="Download"
                onClick={() => download([join(i.name)])}
              >
                <I.Download />
              </button>
              <button
                className="icon"
                title="Rename or move"
                onClick={() => show({ type: "rename", item: i.name })}
              >
                <I.Pencil />
              </button>
              <button
                className="icon"
                title="Delete"
                onClick={() => show({ type: "delete", paths: [join(i.name)] })}
              >
                <I.Trash2 />
              </button>
            </div>
          ))}
          {!items.length && <p>Empty folder. Drop files here to upload.</p>}
        </div>
      ) : (
        <textarea
          spellCheck={false}
          value={content}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "s") {
              e.preventDefault();
              if (dirty) save();
            }
          }}
        />
      )}
      {dialog && (
        <Modal title={titles[dialog.type]} close={() => show(null)}>
          <form onSubmit={submit}>
            {dialog.type === "delete" ? (
              <p>
                Permanently delete{" "}
                <b>
                  {dialog.paths.length > 1
                    ? dialog.paths.length + " items"
                    : dialog.paths[0]}
                </b>
                ? Folders are deleted with everything inside them.
              </p>
            ) : (
              <label>
                {dialog.type === "rename" ? "New path" : "Name"}
                <input
                  name="value"
                  required
                  autoFocus
                  defaultValue={dialog.item ? join(dialog.item) : ""}
                />
              </label>
            )}
            <button
              disabled={busy}
              className={dialog.type === "delete" ? "danger" : "primary"}
            >
              {dialog.type === "delete"
                ? "Delete"
                : dialog.type === "rename"
                  ? "Move"
                  : "Create"}
            </button>
          </form>
        </Modal>
      )}
    </section>
  );
}
