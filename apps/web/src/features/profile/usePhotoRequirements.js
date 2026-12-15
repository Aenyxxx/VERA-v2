import { useRef, useState } from "react";

/**
 * Item 78: the "Photo requirements" card comes before every profile photo is taken.
 * - open() (Upload photo, browse): the card with "Choose photo", which opens the file picker in the same click
 *   (browsers, Safari and phones above all, open a file picker only during the user's own click).
 * - open(file) (a drop): the card holds the file; "Use this photo" continues with it, Cancel drops it.
 * - onInputChange: a file picked after "Choose photo" goes to choose(file). A file that reached the input any other
 *   way (e.g. a screen reader on the hidden input) opens the card holding it, like a drop.
 * @param {{ current: HTMLInputElement | null }} inputRef the hidden file input
 * @param {(file: File) => void} choose the component's own checks, preparation and preview (unchanged)
 */
export function usePhotoRequirements(inputRef, choose) {
  const [card, setCard] = useState(null); // null = closed; { file: File | null }
  const picked = useRef(false); // true only between "Choose photo" and the file input's change

  function open(file = null) {
    picked.current = false;
    setCard({ file });
  }

  function close() {
    picked.current = false;
    setCard(null);
  }

  function onContinue() {
    const held = card?.file;
    close();
    if (held) {
      choose(held);
      return;
    }
    // still inside the Choose photo click: no await, effect or animation before the picker opens
    picked.current = true;
    inputRef.current?.click();
  }

  function onInputChange(event) {
    const file = event.target.files[0];
    event.target.value = ""; // always: choosing the same file again fires a change
    if (!file) return;
    if (picked.current) {
      picked.current = false;
      choose(file);
    } else {
      open(file);
    }
  }

  return {
    open,
    onInputChange,
    dialogProps: { open: Boolean(card), holdsFile: Boolean(card?.file), onContinue, onCancel: close },
  };
}
