import { useRef, type ReactNode } from "react";

export interface FileTriggerProps {
  onFilesSelected: (files: FileList) => void;
  multiple?: boolean;
  accept?: string;
  disabled?: boolean;
  children: (openPicker: () => void) => ReactNode;
}

export function FileTrigger({
  onFilesSelected,
  multiple = false,
  accept,
  disabled = false,
  children,
}: FileTriggerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openPicker = () => {
    if (!disabled) {
      inputRef.current?.click();
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={disabled}
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(e.target.files);
          }
          e.target.value = "";
        }}
      />
      {children(openPicker)}
    </>
  );
}
