"use client";

import { useEffect, useState } from "react";
import api from "../../services/api";

export default function Health() {
    const [message, setMessage] = useState("Checking backend...");

    useEffect(() => {
        api.get("/health")
            .then((res) => {
                setMessage(res.data.message);
            })
            .catch(() => {
                setMessage("Backend connection failed");
            });
    }, []);

    return (
        <main className="p-10">
            <h1 className="text-2xl font-bold">
                Backend Integration Test
            </h1>

            <p className="mt-4">{message}</p>
        </main>
    );
}