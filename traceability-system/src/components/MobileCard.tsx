import type { ReactNode } from "react";

type MobileCardProps = {
    children: ReactNode;
};

export default function MobileCard({children}: MobileCardProps) {
    return (
        <div
            className="
            flex w-full max-w-md flex-col gap-4
            px-5 py-6 bg-gray-100 rounded-2xl
            shadow-[0px_10px_30px_0px_rgba(0,0,0,0.18)]
            outline-1 outline-offset-[-1px] outline-gray-300]
           "
        >
            {children}

        </div>
    );
}