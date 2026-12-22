"use client";

import { createContext } from "react";

// 服务端只传是否接入 DataCenter，浏览器无需知道上游地址。
export const LiveArmContext = createContext(false);
