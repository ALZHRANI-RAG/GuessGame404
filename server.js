const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

// بنك البيانات الضخم والشامل
const gameData = {
    "أعلام دول": [
        { p1Item: "السعودية", p1Img: "https://images.unsplash.com/photo-1589816346900-5847fa27f4da", p2Item: "مصر", p2Img: "https://images.unsplash.com/photo-1539650116574-8efeb43e2750", p1Answers: ["السعودية", "saudi"], p2Answers: ["مصر", "egypt"] },
        { p1Item: "اليابان", p1Img: "https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e", p2Item: "بريطانيا", p2Img: "https://images.unsplash.com/photo-1513635269975-59663e0ac1ad", p1Answers: ["اليابان", "japan"], p2Answers: ["بريطانيا", "uk"] }
    ],
    "مدن ومعالم": [
        { p1Item: "برج إيفل", p1Img: "https://images.unsplash.com/photo-1502602898657-3e91760cbb34", p2Item: "دبي", p2Img: "https://images.unsplash.com/photo-1512453979798-5ea266f8880c", p1Answers: ["برج ايفل", "باريس", "eiffel"], p2Answers: ["دبي", "برج خليفة", "dubai"] }
    ],
    "سيارات": [
        { p1Item: "مرسيدس", p1Img: "https://images.unsplash.com/photo-1618843479313-40f8afb4b4d8", p2Item: "بي ام دبليو", p2Img: "https://images.unsplash.com/photo-1555215695-3004980ad54e", p1Answers: ["مرسيدس", "mercedes"], p2Answers: ["بي ام دبليو", "بي ام", "bmw"] },
        { p1Item: "بورش", p1Img: "https://images.unsplash.com/photo-1614162692292-7ac56d7f7f1e", p2Item: "فراري", p2Img: "https://images.unsplash.com/photo-1583121274602-3e2820c69888", p1Answers: ["بورش", "porsche"], p2Answers: ["فراري", "ferrari"] }
    ]
};

let activeRooms = {};

io.on('connection', (socket) => {
    
    socket.on('hostCreateRoom', (data) => {
        const roomId = Math.floor(1000 + Math.random() * 9000).toString();
        activeRooms[roomId] = {
            host: socket.id,
            hostName: data.name || "المستضيف",
            player: null,
            playerName: "بانتظار الخصم...",
            round: 1,
            maxRounds: 10,
            category: "سيارات",
            itemIndex: 0,
            hostTurn: true,
            hostScore: 0,
            playerScore: 0,
            gameStarted: false
        };
        socket.join(roomId);
        socket.emit('roomCreated', roomId);
    });

    socket.on('playerJoinRoom', (data) => {
        const room = activeRooms[data.room];
        if (room && !room.player) {
            room.player = socket.id;
            room.playerName = data.name || "اللاعب 2";
            socket.join(data.room);
            
            room.gameStarted = true;
            room.round = 1; // التأكيد القاطع على أننا في الجولة الأولى
            
            io.to(data.room).emit('gameStartedSuccessfully');
            sendNextChallenge(data.room);
        } else {
            socket.emit('statusUpdate', { text: "⚠️ الغرفة ممتلئة أو غير موجودة" });
        }
    });

    function sendNextChallenge(roomId) {
        const room = activeRooms[roomId];
        if (!room) return;

        // التحقق من انتهاء الجيم بالكامل
        if (room.round > room.maxRounds) {
            let winnerName = "تعادل!";
            if (room.hostScore > room.playerScore) winnerName = room.hostName;
            if (room.playerScore > room.hostScore) winnerName = room.playerName;

            io.to(roomId).emit('gameOver', { 
                winner: winnerName,
                scoreText: `${room.hostName}: ${room.hostScore} || ${room.playerName}: ${room.playerScore}`
            });
            delete activeRooms[roomId];
            return;
        }

        // اختيار عشوائي ذكي وفصل المتغيرات
        const categories = Object.keys(gameData);
        const randomCat = categories[Math.floor(Math.random() * categories.length)];
        const items = gameData[randomCat];
        const randomIdx = Math.floor(Math.random() * items.length);

        room.category = randomCat;
        room.itemIndex = randomIdx;

        const currentChallenge = gameData[room.category][room.itemIndex];

        // إرسال البيانات بشكل منفصل ومنظم للطرفين
        io.to(room.host).emit('startRoundData', {
            round: room.round,
            category: room.category,
            image: currentChallenge.p1Img,
            myTurn: room.hostTurn,
            hName: room.hostName, hScore: room.hostScore,
            pName: room.playerName, pScore: room.playerScore
        });

        if (room.player) {
            io.to(room.player).emit('startRoundData', {
                round: room.round,
                category: room.category,
                image: currentChallenge.p2Img,
                myTurn: !room.hostTurn,
                hName: room.hostName, hScore: room.hostScore,
                pName: room.playerName, pScore: room.playerScore
            });
        }
    }

    socket.on('gameAction', (data) => {
        const room = activeRooms[data.room];
        if(!room || !room.gameStarted) return;

        if (data.action === 'chat') {
            const currentChallenge = gameData[room.category][room.itemIndex];
            const isHost = socket.id === room.host;
            
            // التحقق من الأدوار
            if ((isHost && !room.hostTurn) || (!isHost && room.hostTurn)) {
                return; 
            }

            const allowedAnswers = isHost ? currentChallenge.p2Answers : currentChallenge.p1Answers;
            const targetWord = isHost ? currentChallenge.p2Item : currentChallenge.p1Item;
            const playerInput = data.text.trim().toLowerCase();

            const isCorrect = allowedAnswers.some(ans => playerInput.includes(ans.toLowerCase()));

            if (isCorrect) {
                if (isHost) room.hostScore += 1; else room.playerScore += 1;
                room.round += 1; // زيادة الجولة فقط هنا
                
                io.to(data.room).emit('statusUpdate', { text: `🎉 صح! ${isHost ? room.hostName : room.playerName} خمن الكلمة: ${targetWord}` });
                room.hostTurn = !room.hostTurn;
                setTimeout(() => sendNextChallenge(data.room), 2000); 
            } else {
                room.hostTurn = !room.hostTurn;
                io.to(data.room).emit('statusUpdate', { text: `❌ تخمين خاطئ! انقلب الدور للخصم.` });
                sendNextChallenge(data.room);
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {});