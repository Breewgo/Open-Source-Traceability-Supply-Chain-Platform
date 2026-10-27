import type {ReactNode} from "react";

type MobileButtonProps = {
    children: ReactNode,
    size?: "sm" | "md" | "lg",
    type?: "button" | "submit" | "reset",
    variant?: "primary" | "secondary",
}

export default function MobileButton({
                                         children,
                                         size = "md",
                                         type = "button",
                                         variant = "primary",
                                     }: MobileButtonProps) {
    const sizeClasses = {
        sm: "px-3 py-2 text-sm",
        md: "px-5 py-3.5 text-base",
        lg: "px-7 py-4 text-lg",
    }[size];
    const variantClasses = {
        primary: "bg-primary text-tertiary",
        secondary: `
            bg-tertiary text-gray-900 
            outline-1 outline-offset-[-1px] outline-gray-300
            `,
    }[variant];

    return (
        <button
            type={type}
            className={`
            self-stretch rounded-lg
            inline-flex justify-center items-center gap-2
            font-semibold ${variantClasses} ${sizeClasses}
            
            cursor-pointer transition duration-150
            hover:brightness-110
            active:brightness-90 active:scale-95
            
            `}
        >
            {children}
        </button>
    )
}