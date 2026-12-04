document.addEventListener("DOMContentLoaded", () => {
    // get and use speed and boost from memory
    function setValuesFromMem() {
        chrome.storage.local.get(["speed"], (result) => {
            const speed = result.speed || 1.0;
            volumeSlider.value = speed;
            setSpeed(speed);
        });

        chrome.storage.local.get(["boost"], (result) => {
            const boost = result.boost || 15;
            if (calculateBoost(boost) !== 1) {
                boostSlider.value = boost;
                setVolume(boost);
            }
        });
    }
    setValuesFromMem(); // when ext is opened

    // Tabs
    const tabs = document.querySelectorAll(".tab");
    const contents = document.querySelectorAll(".tab-content");

    tabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            const selectedTab = tab.getAttribute("data-tab");

            // remove all active classes
            tabs.forEach((t) => t.classList.remove("active"));
            contents.forEach((content) => content.classList.remove("active"));

            // add active class to clicked tab
            tab.classList.add("active");
            document.getElementById(selectedTab).classList.add("active");
        });
    });

    // run on the active tab
    function runScriptOnActiveTab(func, args = []) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
            const tab = tabs[0];
            if (!tab || tab.url.startsWith("chrome://")) return;

            chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: func,
                args: args,
            });
        });
    }

    // input - prevent invalid characters
    const restrictInput = (e) => {
        if (
            e.ctrlKey ||
            e.metaKey ||
            [
                "Backspace",
                "ArrowLeft",
                "ArrowRight",
                "Delete",
                "Tab",
                "Enter",
            ].includes(e.key)
        ) {
            return;
        }
        const validCharacters = /^\d+(\.\d{0,2})?$/; // only numbers with at most 2 decimals
        const value = e.target.value + e.key;

        if (!validCharacters.test(value)) {
            e.preventDefault();
        }
    };

    // input - set event listeners
    ["oldPrice", "newPrice", "price", "weightOrVolume"].forEach((id) => {
        document.getElementById(id).addEventListener("keydown", restrictInput);
    });

    // Speed controller functionality
    const volumeSlider = document.getElementById("speedSlider");
    const volumeDisplay = document.getElementById("speedDisplay");

    // Speed - set speed of tab
    function setSpeed(value) {
        const speed = calculateSpeed(value);
        volumeDisplay.textContent = `${speed.toFixed(2)}x`;
        chrome.storage.local.set({ speed: value });

        runScriptOnActiveTab(setVideoSpeed, [speed, true]);
    }

    function setVideoSpeed(speed, enforce) {
        if (window.__speedIntervalId) {
            clearInterval(window.__speedIntervalId);
            window.__speedIntervalId = null;
        }
        if (!enforce) {
            document.querySelectorAll("video").forEach((video) => {
                video.playbackRate = 1;
                video.defaultPlaybackRate = 1;
            });
        } else {
            window.__speedIntervalId = setInterval(() => {
                document.querySelectorAll("video").forEach((video) => {
                    video.playbackRate = speed;
                    video.defaultPlaybackRate = speed;
                });
            }, 200);
        }
    }

    // Speed - percent to speed - exponential to linear to exponential (continuous)
    const calculateSpeed = (x) => {
        if (x < 25) {
            // (x=0, y=0.1), (x=25, y=0.25)
            return 0.1 * Math.pow(2.5, x / 25);
        } else if (x <= 75) {
            // (x=50, y=1.0), (x=75, y=1.75)
            return 0.03 * x - 0.5;
        } else {
            // (x=100, y=10)
            return 1.75 * Math.pow(10 / 1.75, (x - 75) / 25);
        }
    };

    // Speed - speed to percent
    const calculateSpeedSlider = (speed) => {
        if (speed <= 0.25) {
            return 25 * (Math.log(speed / 0.1) / Math.log(2.5));
        } else if (speed <= 1.75) {
            return (speed + 0.5) / 0.03;
        } else {
            return 75 + 25 * (Math.log(speed / 1.75) / Math.log(10 / 1.75));
        }
    };

    // Speed - silder listener
    volumeSlider.addEventListener("input", () => {
        setSpeed(volumeSlider.value);
    });

    // Speed - quick select
    ["speed-0_5x", "speed-1x", "speed-2x"].forEach((id) => {
        document.getElementById(id).addEventListener("click", function () {
            const speed_value = parseFloat(this.innerHTML);
            console.log(parseFloat(this.innerHTML));
            const speed_percent = calculateSpeedSlider(speed_value);
            volumeSlider.value = speed_percent;
            setSpeed(speed_percent);
        });
    });

    // Speed - stop speed loop
    function clearSpeedModifications() {
        const volume = calculateSpeedSlider(1);
        volumeSlider.value = volume;
        volumeDisplay.textContent = `1.00x`;
        chrome.storage.local.set({ speed: volume });

        runScriptOnActiveTab(setVideoSpeed, [1, false]);
    }

    // Speed - turn off
    document
        .getElementById("turnOffSpeed")
        .addEventListener("click", clearSpeedModifications);

    // Volume Booster functionality
    const boostSlider = document.getElementById("boostSlider");
    const boostDisplay = document.getElementById("boostValue");

    // Volume - set volume of tab
    function setVolume(level) {
        const numericLevel = Number(level);
        const boost = calculateBoost(numericLevel);
        boostDisplay.textContent = `${Math.round(boost * 100)}%`;
        chrome.storage.local.set({ boost: numericLevel });

        runScriptOnActiveTab(setVideoVolumeBoost, [boost]);
    }

    // Volume - set volume boost of videos on page (robust)
    function setVideoVolumeBoost(level) {
        const MAX_BOOST = 100;
        const safeGain = Math.min(Math.max(Number(level) || 0, 0), MAX_BOOST);

        const audioCtx = window._boosterAudioContext || new AudioContext();
        window._boosterAudioContext = audioCtx;

        if (audioCtx.state === "suspended") {
            audioCtx.resume();
        }

        const mediaElements = document.querySelectorAll("video, audio");

        mediaElements.forEach((el) => {
            console.log(el)
            // reuse existing GainNode
            if (el._boosterGainNode) {
                el._boosterTargetGain = safeGain;
                // smoothly ramp volume (fix static)
                el._boosterGainNode.gain.setTargetAtTime(safeGain, audioCtx.currentTime, 0.02);
                return;
            }

            // prevent attaching twice 
            if (el._boosterAttempted) return;
            el._boosterAttempted = true;


            el.volume = 1;
            // el.playbackRate = 1;
            el.muted = false;


            // skip cross-origin media
            const src = el.currentSrc || el.src || "";
            if (src && !src.startsWith("blob:") && !src.startsWith("data:")) {
                try {
                    const isCrossOrigin = new URL(src, location.href).origin !== location.origin;
                    if (isCrossOrigin && !el.crossOrigin) {
                        el._boosterAttempted = false; // allow retry later
                        return;
                    }
                } catch {
                    return;
                }
            }

            try {
                el.volume = 1;
                el.muted = false;
                const source = audioCtx.createMediaElementSource(el);
                const gainNode = audioCtx.createGain();

                // actual max of about 3.4028235E38
                // 0 -> safeGain
                gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
                gainNode.gain.setTargetAtTime(safeGain, audioCtx.currentTime, 0.02);

                // TODO: Source -> Gain -> Compressor (createDynamicsCompressor) -> Output
                //       ^^^ maybe 

                source.connect(gainNode).connect(audioCtx.destination);
                el._boosterGainNode = gainNode;

                // auto pause/play to flush static when video naturally unmutes (experimental)
                let wasMuted = false;
                el.addEventListener("volumechange", () => {
                    if (el.muted || el.volume === 0) {
                        wasMuted = true;
                    } else if (wasMuted && !el.paused) {
                        wasMuted = false;
                        el.pause();
                        setTimeout(() => el.play().catch(() => { }), 50);
                    }
                });
            } catch (err) {
                console.error("Audio boost failed for element:", el, err);
            }
        });
    }

    // Volume - percent to boost - linear to exponential
    function calculateBoost(x) {
        if (x <= 75) {
            return x / 15; // linear: 0–5
        } else {
            // exponential: 5–100 over 25 steps
            return 5 * Math.pow(20, (x - 75) / 25);
        }
    }

    // Volume - boost to percent
    function calculateBoostSlider(x) {
        if (x <= 5) {
            return x * 15; // linear: 0–75
        } else {
            // exponential: 75–100 over 5–100
            return 75 + 25 * (Math.log(x / 5) / Math.log(20));
        }
    }

    // Volume - slider listener
    boostSlider.addEventListener("input", () => {
        setVolume(boostSlider.value);
    });

    // Boost - quick select
    ["boost50", "boost100", "boost200"].forEach((id) => {
        document.getElementById(id).addEventListener("click", function () {
            const boost_value = parseFloat(this.innerHTML) / 100;
            const boost_percent = calculateBoostSlider(boost_value);
            boostSlider.value = boost_percent;
            setVolume(boost_percent);
        });
    });

    // Boost - stop boost
    function disableBooster() {
        // const mediaElements = document.querySelectorAll("video, audio");

        // mediaElements.forEach((el) => {
        //     if (el._boosterGainNode) {
        //         el._boosterGainNode.gain.value = 1; // reset gain
        //     }
        // });

        const boost = calculateBoostSlider(1);
        boostDisplay.textContent = `100%`;
        boostSlider.value = boost;
        chrome.storage.local.set({ boost: boost });

        // update the active tab
        runScriptOnActiveTab(setVideoVolumeBoost, [1]);
    }

    // Boost - turn off
    document
        .getElementById("turnOffBoost")
        .addEventListener("click", disableBooster);

    // Instant Calculator functionality
    const calcInput = document.getElementById("calcInput");
    const calcResult = document.getElementById("calcResult");
    const copyButton = document.getElementById("copyButton");

    calcInput.addEventListener("input", () => {
        let expression = calcInput.value;

        try {
            if (expression.trim()) {
                const bracketsExpr = parseBrackets(expression);
                const result = math.evaluate(bracketsExpr);

                if (typeof result === "number") {
                    const fracResult = math.fraction(result);
                    calcResult.innerText = `${result}`;

                    if (fracResult.d != 1) {
                        calcResult.innerText += ` (${fracResult.n}/${fracResult.d})`;
                    }
                } else if (typeof result === "function") {
                    calcResult.innerText = `supported`;
                } else {
                    calcResult.innerText = result;
                }
            } else {
                calcResult.innerText = "..";
            }
        } catch {
            calcResult.innerText = "...";
        }
    });

    // Calculator - parse brackets functionality
    // TODO: to not change brackets if in a call function
    function parseBrackets(expression) {
        const stack = [];
        const pairs = { "(": ")", "[": "]", "{": "}" };
        const openingBrackets = Object.keys(pairs);
        const closingBrackets = Object.values(pairs);

        for (const ch of expression) {
            if (openingBrackets.includes(ch)) {
                stack.push(ch);
            } else if (closingBrackets.includes(ch)) {
                if (stack.length !== 0) {
                    const lastOpen = stack[stack.length - 1];
                    if (pairs[lastOpen] === ch) {
                        stack.pop();
                    }
                }
            }
        }
        while (stack.length > 0) {
            expression += pairs[stack.pop()];
        }
        return expression.replace(/[\[\{]/g, "(").replace(/[\]\}]/g, ")");
    }

    // Calculator - auto close brackets select functionality
    calcInput.addEventListener("keydown", (e) => {
        const pairs = {
            "(": ")",
            "[": "]",
            "{": "}",
        };

        if (pairs[e.key] && !e.ctrlKey) {
            const start = calcInput.selectionStart;
            const end = calcInput.selectionEnd;

            if (start !== end) {
                e.preventDefault();

                const before = calcInput.value.slice(0, start);
                const selected = calcInput.value.slice(start, end);
                const after = calcInput.value.slice(end);

                calcInput.value = before + e.key + selected + pairs[e.key] + after;

                calcInput.selectionStart =
                    start + e.key.length + selected.length + pairs[e.key].length;
                calcInput.selectionEnd = calcInput.selectionStart;
            }
        }
    });

    // Calculator - copy to clipboard functionality
    copyButton.addEventListener("click", () => {
        const resultText = calcResult.innerText;
        const endIndexBracket = resultText.indexOf(" (");
        let textToCopy = resultText;
        if (endIndexBracket !== -1) {
            textToCopy = resultText.substring(0, endIndexBracket);
        }
        navigator.clipboard
            .writeText(textToCopy)
            .then(() => {
                copyButton.innerText = "Copied!";
                setTimeout(() => {
                    copyButton.innerText = "Copy";
                }, 500);
            })
            .catch((err) => {
                console.error("Failed to copy:", err);
                alert("Failed to copy: ", err.message);
            });
    });

    // Discount Calculator functionality
    document.getElementById("calculateDiscount").addEventListener("click", () => {
        const oldPrice = parseFloat(document.getElementById("oldPrice").value);
        const newPrice = parseFloat(document.getElementById("newPrice").value);

        const discount = ((oldPrice - newPrice) / oldPrice) * 100;
        document.getElementById(
            "resultDiscount"
        ).innerText = `Discount: ${discount.toFixed(2)}%`;
    });

    // Price Conversion to $/100g or $/100ml
    document.getElementById("convertPrice").addEventListener("click", () => {
        const priceValue = parseFloat(document.getElementById("price").value);
        const weightOrVolumeValue = parseFloat(
            document.getElementById("weightOrVolume").value
        );

        const pricePer100 = (priceValue / weightOrVolumeValue) * 100;
        document.getElementById("resultPrice").innerText = `$${pricePer100.toFixed(
            2
        )} per 100g/ml`;
    });

    // Discount - if Enter
    document.getElementById("oldPrice").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            document.getElementById("newPrice").focus();
        }
    });

    document.getElementById("newPrice").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            document.getElementById("calculateDiscount").click();
        }
    });

    // Price - if Enter
    document.getElementById("price").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            document.getElementById("weightOrVolume").focus();
        }
    });

    document.getElementById("weightOrVolume").addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            document.getElementById("convertPrice").click();
        }
    });

    document.getElementById("add").addEventListener("click", (e) => {
        const element = document.getElementById("counter");
        const innerHtmlString = element.innerHTML;
        const stringIntVal = parseInt(innerHtmlString, 10) || 0;
        element.innerHTML = stringIntVal + 1;
    });

    document.getElementById("reset").addEventListener("click", (e) => {
        const element = document.getElementById("counter");
        element.innerHTML = 0;
    });
});
