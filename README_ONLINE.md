# DUCK RACE ONLINE

Bản này dành để chạy trên hosting công khai. Sau khi deploy, Host chỉ cần mở URL website.

## Luồng sử dụng
1. Host mở URL website.
2. Phòng tự tạo và QR xuất hiện.
3. Người chơi dùng bất kỳ Wi-Fi/4G/5G nào quét QR.
4. Nhập tên và tham gia.
5. Host bấm BẮT ĐẦU 2 PHÚT.

## Deploy trên Render
- Runtime: Node
- Build Command: npm install
- Start Command: npm start
- Health Check: /health

`server.js` dùng biến môi trường `PORT` do hosting cấp và tự lấy domain HTTPS hiện tại để sinh QR.
Không cần IP LAN, cùng Wi-Fi, Node.js trên máy Host, hay Windows Firewall.
