import { useId, useState } from "react";

interface StyledFormInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  isTextArea?: boolean;
  error?: string | null;
  type?: string;
}

const StyledFormInput = ({
  label,
  value,
  onChange,
  maxLength,
  isTextArea = false,
  error,
  type = "text",
}: StyledFormInputProps) => {
  const [isFocused, setIsFocused] = useState(false);
  const id = useId();

  return (
    <div
      className={`mt-6 flex flex-col rounded-md border px-3 py-1 transition-colors duration-200 ${
        isFocused ? "border-btn-blue" : "border-white/20"
      } ${isTextArea ? "h-20" : "h-14"} ${error ? "border-red-500" : ""}`}
    >
      <div className="flex justify-between">
        <label
          htmlFor={id}
          className={`transition-colors duration-200 ${
            isFocused ? "text-btn-blue" : "text-white/40"
          }`}
        >
          {label}
        </label>
        <span className="text-sm text-white/40">
          {value.length}/{maxLength}
        </span>
      </div>
      {isTextArea ? (
        <textarea
          id={id}
          value={value}
          onChange={(event) => {
            if (event.target.value.length <= maxLength || event.target.value.length < value.length) {
              onChange(event.target.value);
            }
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          name={label.toLowerCase()}
          autoComplete="off"
          placeholder="I like turtles..."
          className="w-full resize-none bg-transparent text-white outline-none placeholder:text-white/40"
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          onChange={(event) => {
            if (event.target.value.length <= maxLength || event.target.value.length < value.length) {
              onChange(event.target.value);
            }
          }}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          name={label.toLowerCase()}
          autoComplete="off"
          className="w-full bg-transparent text-white outline-none placeholder:text-white/40"
        />
      )}
    </div>
  );
};

export default StyledFormInput;
