/**
 * Regex Find & Replace for any <textarea>.
 *
 * const replacer = attachRegexReplacer({
 *   textarea, findInput, replaceInput, statusSpan, replaceBtn
 * });
 *
 * Find input:    foo\d+        (flags "gm" by default)
 *                /foo\d+/i     (your own flags, "g" is added automatically)
 * Replace input: $1, $2, $&, $<name>, \n, \t
 *
 * onBeforeReplace(textarea): optional, e.g. your saveUndoState
 *
 * replacer.refresh()  -> call after changing textarea.value from code
 * replacer.destroy()  -> remove highlights and event listeners
 */
function attachRegexReplacer({
    textarea,
    findInput,
    replaceInput,
    statusSpan,
    replaceBtn,
    highlightColor = "rgba(255, 165, 0, 0.4)",
    maxHighlights = 5000,
    onBeforeReplace,
}) {
    // A textarea can't style its own text, so a click-through copy of the text
    // (invisible letters, visible backgrounds) is laid exactly on top of it.
    const overlay = document.createElement("div");
    const content = document.createElement("div");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.cssText = "all:initial;position:absolute;left:0;top:0;overflow:hidden;" + "pointer-events:none;box-sizing:border-box;display:none;";
    overlay.appendChild(content);
    textarea.after(overlay);

    const COPIED_STYLES = [
        "fontFamily",
        "fontSize",
        "fontWeight",
        "fontStyle",
        "fontVariant",
        "fontStretch",
        "lineHeight",
        "letterSpacing",
        "wordSpacing",
        "textTransform",
        "textIndent",
        "textAlign",
        "direction",
        "tabSize",
        "whiteSpace",
        "wordBreak",
        "overflowWrap",
        "textRendering",
    ];

    let frame = 0;

    function buildRegex() {
        const raw = findInput.value;
        if (!raw) return null;

        const literal = raw.match(/^\/(.+)\/([dgimsuvy]*)$/);
        const source = literal ? literal[1] : raw;
        let flags = literal ? literal[2] : "gm";
        if (!flags.includes("g")) flags += "g";

        return new RegExp(source, flags); // throws if invalid
    }

    function setStatus(text, isError = false) {
        statusSpan.textContent = text;
        statusSpan.style.color = isError ? "crimson" : "";
    }

    function syncPosition() {
        if (!textarea.offsetParent && !textarea.getClientRects().length) {
            overlay.style.display = "none"; // textarea is hidden
            return;
        }

        const cs = getComputedStyle(textarea);
        overlay.style.display = "block";
        COPIED_STYLES.forEach((prop) => (content.style[prop] = cs[prop]));
        content.style.color = "transparent";
        overlay.style.padding = `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`;
        overlay.style.width = `${textarea.clientWidth}px`;
        overlay.style.height = `${textarea.clientHeight}px`;
        overlay.style.zIndex = cs.zIndex === "auto" ? "auto" : String(Number(cs.zIndex) + 1);

        // Move the overlay by the difference between where it is and where it should be.
        const target = textarea.getBoundingClientRect();
        const current = overlay.getBoundingClientRect();
        overlay.style.left = `${overlay.offsetLeft + target.left + textarea.clientLeft - current.left}px`;
        overlay.style.top = `${overlay.offsetTop + target.top + textarea.clientTop - current.top}px`;

        syncScroll();
    }

    function syncScroll() {
        content.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
    }

    function update() {
        content.textContent = "";
        replaceBtn.disabled = true;

        let regex;
        try {
            regex = buildRegex();
        } catch (err) {
            setStatus("Invalid regex", true);
            statusSpan.title = err.message;
            overlay.style.display = "none";
            return;
        }
        statusSpan.title = "";

        if (!regex) {
            setStatus("");
            overlay.style.display = "none";
            return;
        }

        const text = textarea.value;
        const fragment = document.createDocumentFragment();
        let count = 0;
        let last = 0;

        for (const match of text.matchAll(regex)) {
            count++;
            if (count > maxHighlights) continue; // keep counting, stop drawing

            const end = match.index + match[0].length;
            fragment.append(text.slice(last, match.index));

            const mark = document.createElement("span");
            mark.textContent = match[0];
            mark.style.cssText = `background:${highlightColor};border-radius:2px;`;
            // Empty matches (^, $, \b, lookarounds) get a thin marker without shifting text.
            if (!match[0]) mark.style.boxShadow = `0 0 0 1px ${highlightColor}`;
            fragment.append(mark);
            last = end;
        }
        // The extra space keeps a trailing newline's height.
        fragment.append(text.slice(last) + " ");
        content.append(fragment);

        setStatus(count === 0 ? "No matches" : `${count} match${count > 1 ? "es" : ""}`);
        replaceBtn.disabled = count === 0 || textarea.readOnly || textarea.disabled;
        syncPosition();
    }

    function scheduleUpdate() {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(update);
    }

    function replaceAll() {
        if (textarea.readOnly || textarea.disabled) return;

        let regex;
        try {
            regex = buildRegex();
        } catch {
            return update();
        }
        if (!regex) return;

        const count = [...textarea.value.matchAll(regex)].length;
        if (!count) return update();

        // Let the user type \n, \t and \\ in a single-line input.
        // In regexReplacer.js, inside replaceAll(), replace the `const replacement = ...` statement
        const replacement = replaceInput.value.replace(/\\([nt\\])/g, (_, ch) => ({ n: "\n", t: "\t", "\\": "\\" })[ch]).replaceAll("🟩", "$$&"); // 🟩 = the matched text
        // Find:    cat|dog
        // Replace: <start_text>🟩<end_text>
        // Result:  <start_text>cat<end_text>, <start_text>dog<end_text>
        const result = textarea.value.replace(regex, replacement);
        const { scrollTop, scrollLeft } = textarea;

        if (result !== textarea.value) {
            // execCommand keeps Ctrl+Z working; assigning .value would erase undo history.
            onBeforeReplace?.(textarea); // runs before the text and selection change
            textarea.focus();
            textarea.select();
            document.execCommand(result ? "insertText" : "delete", false, result);

            if (textarea.value !== result) {
                textarea.value = result;
                textarea.dispatchEvent(new Event("input", { bubbles: true }));
            }
            textarea.scrollTop = scrollTop;
            textarea.scrollLeft = scrollLeft;
        }

        cancelAnimationFrame(frame);
        update();
        setStatus(`Replaced ${count}`);
    }

    function onEnter(e) {
        if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            replaceAll();
        }
    }

    function onClick(e) {
        e.preventDefault(); // in case the button is inside a <form>
        replaceAll();
    }

    findInput.addEventListener("input", scheduleUpdate);
    textarea.addEventListener("input", scheduleUpdate);
    textarea.addEventListener("scroll", syncScroll);
    textarea.addEventListener("focus", scheduleUpdate);
    replaceInput.addEventListener("keydown", onEnter);
    replaceBtn.addEventListener("click", onClick);
    window.addEventListener("resize", scheduleUpdate);

    // Follows textarea resizing, window resizing and minimize/restore.
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(textarea);
    if (textarea.parentElement) observer.observe(textarea.parentElement);

    update();

    return {
        refresh: update,
        destroy() {
            cancelAnimationFrame(frame);
            observer.disconnect();
            findInput.removeEventListener("input", scheduleUpdate);
            textarea.removeEventListener("input", scheduleUpdate);
            textarea.removeEventListener("scroll", syncScroll);
            textarea.removeEventListener("focus", scheduleUpdate);
            replaceInput.removeEventListener("keydown", onEnter);
            replaceBtn.removeEventListener("click", onClick);
            window.removeEventListener("resize", scheduleUpdate);
            overlay.remove();
            setStatus("");
            replaceBtn.disabled = false;
        },
    };
}
