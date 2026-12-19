import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "DrishtiAI",
    description: "Accessible Learning Platform"
};

export default function RootLayout({
    children
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en">
            <body>{children}</body>
        </html>
    );
}