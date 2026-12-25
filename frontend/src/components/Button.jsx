export default function Button({ variant = "primary", type = "button", className = "", ...props }) {
  return <button {...props} type={type} className={`qs-button qs-button--${variant} ${className}`} />;
}
