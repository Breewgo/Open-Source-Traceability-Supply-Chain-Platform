import type { ReactNode } from "react";

type MobileButtonProps = {
    children: ReactNode;
    size?: "sm" | "md" | "lg";
    type?: "button" | "submit" | "reset";
}

export default function MobileButton({children, size = "md", type = "button"}: MobileButtonProps) {
    const sizeClasses = {
        sm: "px-3 py-2 text-sm",
        md: "px-5 py-3.5 text-base",
        lg: "px-7 py-4 text-lg",
    }[size];

    return (
        <button
            type={type}
            className={`
            self-stretch bg-primary rounded-lg
            inline-flex justify-center items-center gap-2
            text-tertiary ${sizeClasses}
            
            cursor-pointer transition duration-150
            hover:brightness-110
            active:brightness-90 active:scale-95
            
            `}
        >
            {children}
        </button>
    )
}