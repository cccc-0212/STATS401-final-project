// dashboard.js - 完整版（自动加载AGI_cleaned.csv + 神经网络可视化 + 5类Sentiment + 白色背景）

// ==================== 全局数据存储 ====================
let globalData = [];
let filteredData = [];
let excludedWords = new Set();
let neuralNetworkSimulation = null;

// Word cloud options
let wordCloudOptions = {
    ignoreCase: true,
    ignoreNumbers: true
};

// ==================== 初始化 ====================
function initDashboard() {
    // 设置白色背景
    document.body.style.background = '#ffffff';
    document.body.style.color = '#333333';
    
    setupEventListeners();
    
    // 自动加载本地CSV文件
    loadLocalCSV();
}

function loadLocalCSV() {
    const statusEl = document.getElementById('uploadStatus');
    const infoEl = document.getElementById('fileInfo');
    
    if (statusEl) {
        showStatus('Loading AGI_cleaned.csv...', 'loading');
    }
    
    fetch('AGI_cleaned.csv')
        .then(response => {
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            return response.text();
        })
        .then(csv => {
            try {
                const parsed = parseCSV(csv);
                
                if (parsed.length === 0) {
                    throw new Error('No valid data found in CSV');
                }
                
                globalData = parsed;
                filteredData = [...globalData];
                
                showStatus(`Successfully loaded ${parsed.length} tweets`, 'success');
                if (infoEl) {
                    infoEl.textContent = `File: AGI_cleaned.csv | Records: ${parsed.length}`;
                }
                
                // 更新过滤器选项
                updateFilterOptions();
                
                // 更新所有可视化
                updateDashboard();
                
                // 初始化神经网络
                if (typeof d3 !== 'undefined') {
                    initNeuralNetwork();
                } else {
                    ensureD3Loaded(() => initNeuralNetwork());
                }
                
            } catch (err) {
                showStatus('Error parsing file: ' + err.message, 'error');
                console.error(err);
            }
        })
        .catch(err => {
            showStatus('Error loading file: ' + err.message, 'error');
            console.error('Failed to load AGI_cleaned.csv:', err);
            // 显示空状态
            showEmptyState();
        });
}

function showEmptyState() {
    const containers = ['wordCloud', 'keywordBar', 'monthlyHeatmap', 'sentimentWave'];
    containers.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.innerHTML = `
                <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: #666666; text-align: center; padding: 20px;">
                    <div style="font-size: 3em; margin-bottom: 15px;">📊</div>
                    <div style="font-size: 1.1em; margin-bottom: 10px;">No Data Loaded</div>
                    <div style="font-size: 0.9em; opacity: 0.7;">Please ensure AGI_cleaned.csv exists</div>
                </div>
            `;
        }
    });
}

function setupEventListeners() {
    // 过滤器监听
    ['categoryFilter', 'sentimentFilter', 'yearFilter'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('change', updateDashboard);
    });

    // 排除词输入监听
    const excludeInput = document.getElementById('excludeWordsInput');
    if (excludeInput) {
        excludeInput.addEventListener('keypress', handleExcludeInput);
    }
}

function showStatus(message, type) {
    const statusEl = document.getElementById('uploadStatus');
    const statusText = document.getElementById('statusText');
    
    if (statusEl) {
        statusEl.className = `status-badge ${type}`;
        statusEl.style.display = 'inline-flex';
        
        if (statusText) {
            statusText.textContent = message;
        }
        
        // 加载状态显示spinner，成功/错误不显示
        const spinner = statusEl.querySelector('.spinner');
        if (spinner) {
            spinner.style.display = type === 'loading' ? 'block' : 'none';
        }
    }
}

// ==================== CSV文件处理 ====================
function parseCSV(csv) {
    const lines = csv.split('\n').filter(l => l.trim());
    if (lines.length < 2) throw new Error('CSV must have at least a header and one data row');

    // 解析标题行
    const headers = parseCSVLine(lines[0]);
    
    // 智能字段映射：尝试找到对应的字段
    const fieldMap = detectFields(headers);
    console.log('Detected fields:', fieldMap);

    const data = [];
    
    for (let i = 1; i < lines.length; i++) {
        const values = parseCSVLine(lines[i]);
        if (values.length < 2) continue; // 跳过空行

        const row = {};
        headers.forEach((h, idx) => {
            row[h] = values[idx] || '';
        });

        // 提取标准化数据
        const parsedRow = extractRowData(row, fieldMap, i);
        if (parsedRow.tweet_text) {
            data.push(parsedRow);
        }
    }

    return data;
}

function parseCSVLine(line) {
    const values = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        const nextChar = line[i + 1];

        if (char === '"') {
            if (inQuotes && nextChar === '"') {
                current += '"';
                i++; // 跳过下一个引号
            } else {
                inQuotes = !inQuotes;
            }
        } else if (char === ',' && !inQuotes) {
            values.push(current.trim());
            current = '';
        } else {
            current += char;
        }
    }
    values.push(current.trim());
    return values;
}

function detectFields(headers) {
    const map = {
        text: null,
        category: null,
        sentiment: null,
        date: null,
        engagement: null,
        author: null
    };

    const lowerHeaders = headers.map(h => h.toLowerCase());

    // 文本字段
    const textFields = ['tweet_text', 'text', 'content', 'tweet_content', 'message', 'tweet', 'full_text', 'body'];
    map.text = findField(textFields, lowerHeaders, headers);

    // 类别字段
    const catFields = ['category', 'tweet_type', 'type', 'topic', 'theme', 'label', 'class'];
    map.category = findField(catFields, lowerHeaders, headers);

    // 情感字段
    const sentFields = ['sentiment', 'stance', 'emotion', 'sentiment_label', 'polarity', 'attitude'];
    map.sentiment = findField(sentFields, lowerHeaders, headers);

    // 日期字段
    const dateFields = ['date', 'tweet_pub_time', 'pub_time', 'created_at', 'timestamp', 'time', 'datetime', 'created'];
    map.date = findField(dateFields, lowerHeaders, headers);

    // 参与度字段（可能是多个字段的组合）
    const engagementFields = ['engagement', 'tweet_likes', 'likes', 'like_count', 'favorite_count'];
    map.engagement = findField(engagementFields, lowerHeaders, headers);

    // 作者字段
    const authorFields = ['account_id', 'author', 'user', 'username', 'screen_name', 'user_id', 'account'];
    map.author = findField(authorFields, lowerHeaders, headers);

    return map;
}

function findField(possibleNames, lowerHeaders, originalHeaders) {
    for (let name of possibleNames) {
        const idx = lowerHeaders.indexOf(name);
        if (idx !== -1) return originalHeaders[idx];
    }
    return null;
}

function extractRowData(row, fieldMap, index) {
    // 提取文本
    let tweetText = '';
    if (fieldMap.text) {
        tweetText = cleanText(row[fieldMap.text]);
    }

    // 提取类别
    let category = 'unknown';
    if (fieldMap.category) {
        category = (row[fieldMap.category] || 'unknown').toLowerCase().trim();
    }

    // 提取情感 - 使用新的5类标准化
    let sentiment = 'neutral';
    if (fieldMap.sentiment) {
        sentiment = normalizeSentiment(row[fieldMap.sentiment]);
    }

    // 提取并标准化日期
    let date = '';
    if (fieldMap.date) {
        date = parseDate(row[fieldMap.date]);
    }
    if (!date) {
        // 生成一个基于索引的模拟日期（用于测试）
        date = `2023-${String((index % 12) + 1).padStart(2, '0')}-${String((index % 28) + 1).padStart(2, '0')}`;
    }

    // 计算参与度
    let engagement = 0;
    if (fieldMap.engagement) {
        const val = row[fieldMap.engagement];
        engagement = parseInt(val) || 0;
    } else {
        // 尝试组合多个字段
        const likes = parseInt(row['tweet_likes'] || row['likes'] || row['like_count'] || 0);
        const reposts = parseInt(row['tweet_reposts'] || row['reposts'] || row['retweet_count'] || 0);
        const replies = parseInt(row['tweet_replies'] || row['replies'] || row['reply_count'] || 0);
        engagement = likes + reposts + replies;
    }

    // 提取作者
    let author = `user_${index % 20}`;
    if (fieldMap.author) {
        author = row[fieldMap.author] || author;
    }

    return {
        tweet_text: tweetText,
        category: category,
        sentiment: sentiment,
        date: date,
        engagement: engagement,
        author: author,
        // 保留原始数据以供调试
        _raw: row
    };
}

function cleanText(text) {
    if (!text) return '';
    return text
        .replace(/^["']|["']$/g, '') // 去除首尾引号
        .replace(/\\n/g, ' ')        // 换行符转空格
        .replace(/\s+/g, ' ')        // 多个空格合并
        .trim();
}

function parseDate(dateStr) {
    if (!dateStr) return '';
    
    // 尝试多种日期格式
    const formats = [
        /^\d{4}-\d{2}-\d{2}/,                    // 2023-01-15
        /^\d{2}\/\d{2}\/\d{4}/,                  // 01/15/2023
        /^\d{4}\/\d{2}\/\d{2}/,                  // 2023/01/15
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/,  // ISO格式
        /^\d{4}\d{2}\d{2}/                       // 20230115
    ];

    // 如果已经是标准格式
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        return dateStr;
    }

    // 尝试解析
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
        return date.toISOString().split('T')[0];
    }

    return '';
}

// ==================== 修复：支持5类Sentiment ====================
function normalizeSentiment(sent) {
    if (!sent) return 'neutral';
    const s = sent.toLowerCase().trim();
    
    // 精确匹配5个类别（保留原始值）
    const validSentiments = ['positive', 'mildly positive', 'neutral', 'mildly negative', 'negative'];
    if (validSentiments.includes(s)) {
        return s;
    }
    
    // 处理HTML中的filter选项（very positive -> positive, very negative -> negative）
    if (s === 'very positive') return 'positive';
    if (s === 'very negative') return 'negative';
    
    // 模糊匹配（针对变体写法）
    if (['pos', '1', 'happy', 'good', 'favorable', 'support', 'excellent', 'great'].some(p => s.includes(p))) {
        return s.includes('mild') ? 'mildly positive' : 'positive';
    }
    if (['neg', '-1', 'sad', 'bad', 'unfavorable', 'oppose', 'terrible', 'awful'].some(n => s.includes(n))) {
        return s.includes('mild') ? 'mildly negative' : 'negative';
    }
    if (['neu', '0', 'mixed', 'objective', 'okay', 'average'].some(n => s.includes(n))) return 'neutral';
    
    // 默认neutral
    return 'neutral';
}

// ==================== 过滤器管理 ====================
function updateFilterOptions() {
    // 提取所有唯一的类别、情感、年份
    const categories = [...new Set(globalData.map(d => d.category))].sort();
    const sentiments = [...new Set(globalData.map(d => d.sentiment))].sort();
    const years = [...new Set(globalData.map(d => d.date.substring(0, 4)))].sort();

    updateSelect('categoryFilter', categories, 'all');
    updateSelect('sentimentFilter', sentiments, 'all');
    updateSelect('yearFilter', years, 'all');
}

function updateSelect(id, options, defaultValue) {
    const select = document.getElementById(id);
    if (!select) return;

    // 保留当前的"all"选项
    const currentValue = select.value;
    select.innerHTML = `<option value="all">All</option>`;
    
    options.forEach(opt => {
        if (opt && opt !== 'unknown') {
            const option = document.createElement('option');
            option.value = opt;
            option.textContent = opt.charAt(0).toUpperCase() + opt.slice(1);
            select.appendChild(option);
        }
    });

    if (currentValue && [...select.options].some(o => o.value === currentValue)) {
        select.value = currentValue;
    }
}

function filterData() {
    const catFilter = document.getElementById('categoryFilter')?.value || 'all';
    const sentFilter = document.getElementById('sentimentFilter')?.value || 'all';
    const yearFilter = document.getElementById('yearFilter')?.value || 'all';

    return globalData.filter(d => {
        const matchCat = catFilter === 'all' || d.category === catFilter;
        const matchSent = sentFilter === 'all' || d.sentiment === sentFilter;
        const matchYear = yearFilter === 'all' || d.date.startsWith(yearFilter);
        return matchCat && matchSent && matchYear;
    });
}

// ==================== 关键词提取（改进版） ====================
function extractKeywords(text) {
    if (!text) return [];
    
    const defaultStopWords = new Set([
        'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
        'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did',
        'will', 'would', 'could', 'should', 'may', 'might', 'must', 'can', 'this', 'that', 'these',
        'those', 'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them',
        'my', 'your', 'his', 'her', 'its', 'our', 'their', 'rt', 'via', 'amp', 'co', 'https', 'http',
        'as', 'from', 'up', 'about', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
        'between', 'under', 'again', 'further', 'then', 'once', 'here', 'there', 'when', 'where',
        'why', 'how', 'all', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor',
        'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just', 'now', 'get', 'like',
        'know', 'think', 'see', 'make', 'take', 'come', 'go', 'want', 'say', 'said', 'says', 'time',
        'way', 'even', 'also', 'back', 'good', 'new', 'first', 'last', 'long', 'great', 'little',
        'old', 'right', 'big', 'high', 'different', 'small', 'large', 'next', 'early', 'young',
        'important', 'public', 'bad', 'able', 'day', 'still', 'well', 'man', 'year', 'need', 'people'
    ]);

    const allStopWords = new Set([...defaultStopWords, ...excludedWords]);

    let processedText = wordCloudOptions.ignoreCase ? text.toLowerCase() : text;

    // 分词并过滤
    let words = processedText
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter(word => {
            if (word.length <= 2) return false;
            const wordLower = word.toLowerCase();
            if (allStopWords.has(wordLower)) return false;
            if (word.startsWith('http')) return false;
            if (wordCloudOptions.ignoreNumbers && /^\d+$/.test(word)) return false;
            return true;
        });

    return words;
}

// 专门为网络图提取更有意义的关键词
function extractNetworkKeywords(text) {
    if (!text) return [];
    const textLower = text.toLowerCase();
    const found = new Set();

    // 1. 领域特定关键词（支持部分匹配）
    const domainTerms = [
        { term: 'ai', patterns: [/\bai\b/, /artificial intelligence/] },
        { term: 'agi', patterns: [/\bagi\b/, /artificial general intelligence/] },
        { term: 'ml', patterns: [/\bml\b/, /machine learning/] },
        { term: 'nlp', patterns: [/\bnlp\b/, /natural language/] },
        { term: 'robot', patterns: [/\brobot/, /robotics/] },
        { term: 'ethics', patterns: [/\bethic/, /moral/] },
        { term: 'safety', patterns: [/\bsafety/, /risk/, /danger/] },
        { term: 'future', patterns: [/\bfuture/, /upcoming/] },
        { term: 'human', patterns: [/\bhuman/, /humanity/, /people/] },
        { term: 'tech', patterns: [/\btech/, /technology/] },
        { term: 'data', patterns: [/\bdata\b/] },
        { term: 'model', patterns: [/\bmodel/, /gpt/, /llm/, /llama/, /claude/] },
        { term: 'learning', patterns: [/\blearning/, /training/] }
    ];

    domainTerms.forEach(item => {
        for (let pattern of item.patterns) {
            if (pattern.test(textLower)) {
                found.add(item.term);
                break;
            }
        }
    });

    // 2. 提取命名实体（大写字母开头的连续单词）
    const entities = text.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*\b/g) || [];
    entities.forEach(e => {
        if (e.length > 3 && !['The', 'This', 'That', 'With', 'From'].includes(e)) {
            found.add(e.toLowerCase().replace(/\s+/g, '_'));
        }
    });

    // 3. 提取Hashtag
    const hashtags = text.match(/#\w+/g) || [];
    hashtags.forEach(tag => {
        found.add(tag.substring(1).toLowerCase());
    });

    // 4. 提取@提及
    const mentions = text.match(/@\w+/g) || [];
    mentions.forEach(mention => {
        found.add(mention.toLowerCase());
    });

    return Array.from(found).slice(0, 6);
}

function calculateKeywordFrequencies(data) {
    const keywordCounts = {};
    data.forEach(tweet => {
        const keywords = extractKeywords(tweet.tweet_text);
        keywords.forEach(kw => {
            keywordCounts[kw] = (keywordCounts[kw] || 0) + 1;
        });
    });
    return Object.entries(keywordCounts).sort((a, b) => b[1] - a[1]);
}

// ==================== 修改1: Word Cloud使用收窄的绿色系范围（确保可读性） ====================
function createWordCloud(keywordData) {
    const container = document.getElementById('wordCloud');
    if (!container) return;
    
    // 清除容器内容（包括空状态提示）
    container.innerHTML = '';

    if (keywordData.length === 0) {
        container.innerHTML = '<div style="color: #666666; text-align: center; padding-top: 50px;">No keywords found</div>';
        return;
    }

    const width = container.clientWidth || 800;
    const height = 400;

    const displayData = keywordData.slice(0, 60);
    const maxCount = displayData[0][1];
    const minCount = displayData[displayData.length - 1][1];

    const fontScale = d3.scaleLinear()
        .domain([minCount, maxCount])
        .range([14, 70]);

    // 改进：收窄颜色范围，避免太浅或太深，确保所有文字清晰可见
    // 使用中等亮度到中深绿色的范围，避免接近白色的极浅绿
    const customColorScale = d3.scaleLinear()
        .domain([minCount, 
                 minCount + (maxCount - minCount) * 0.25,
                 minCount + (maxCount - minCount) * 0.5,
                 minCount + (maxCount - minCount) * 0.75,
                 maxCount])
        .range(['#4ade80',   // 中等亮绿（确保在白色背景清晰可见）
                '#22c55e',   // 标准绿
                '#16a34a',   // 深绿
                '#15803d',   // 更深绿
                '#166534'])  // 最深绿（但不过分深）
        .clamp(true);

    const words = displayData.map(([text, count]) => ({
        text: text,
        size: fontScale(count),
        count: count,
        color: customColorScale(count)
    }));

    const svg = d3.select('#wordCloud')
        .append('svg')
        .attr('width', width)
        .attr('height', height);

    const layout = d3.layout.cloud()
        .size([width, height])
        .words(words)
        .padding(5)
        .rotate(() => ~~(Math.random() * 2) * 90)
        .font('Segoe UI')
        .fontSize(d => d.size)
        .on('end', draw);

    layout.start();

    function draw(words) {
        const g = svg.append('g')
            .attr('transform', `translate(${width/2},${height/2})`);

        g.selectAll('text')
            .data(words)
            .enter().append('text')
            .style('font-size', d => `${d.size}px`)
            .style('font-family', 'Segoe UI')
            .style('font-weight', '600')
            .style('fill', d => d.color)
            .style('cursor', 'pointer')
            .attr('text-anchor', 'middle')
            .attr('transform', d => `translate(${d.x},${d.y})rotate(${d.rotate})`)
            .text(d => d.text)
            .append('title')
            .text(d => `${d.text}: ${d.count} occurrences`);
    }
}

// ==================== Bar Chart使用收窄的绿色系范围（确保可读性） ====================
function createKeywordBarChart(keywordData) {
    const container = document.getElementById('keywordBar');
    if (!container) return;
    
    // 清除容器内容
    container.innerHTML = '';

    const displayData = keywordData.slice(0, 15).reverse();

    const maxCount = Math.max(...displayData.map(d => d[1]));
    const minCount = Math.min(...displayData.map(d => d[1]));
    
    // 改进：使用收窄的颜色范围，确保所有条形都有足够的对比度
    const getBarColor = (count) => {
        const range = maxCount - minCount || 1;
        // 使用线性映射保持直观性，但收窄颜色范围
        const normalized = (count - minCount) / range;
        
        // 收窄的颜色范围：从中等绿到深绿，避免太浅或太深
        const colors = [
            { t: 0.0, c: '#4ade80' },  // 中等亮绿（起点，确保可见）
            { t: 0.25, c: '#22c55e' }, // 标准绿
            { t: 0.5, c: '#16a34a' },  // 深绿
            { t: 0.75, c: '#15803d' }, // 更深绿
            { t: 1.0, c: '#166534' }   // 最深绿（终点，不过分深）
        ];
        
        // 找到对应的区间并插值
        for (let i = 0; i < colors.length - 1; i++) {
            if (normalized >= colors[i].t && normalized <= colors[i+1].t) {
                const localT = (normalized - colors[i].t) / (colors[i+1].t - colors[i].t);
                return d3.interpolateRgb(colors[i].c, colors[i+1].c)(localT);
            }
        }
        return colors[colors.length - 1].c;
    };

    const colors = displayData.map(d => getBarColor(d[1]));

    const trace = {
        y: displayData.map(d => d[0]),
        x: displayData.map(d => d[1]),
        type: 'bar',
        orientation: 'h',
        marker: {
            color: colors,
            line: {
                color: 'rgba(0,0,0,0.1)',
                width: 1
            }
        },
        text: displayData.map(d => d[1]),
        textposition: 'outside',
        textfont: { color: '#333333', size: 11 }
    };

    const layout = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        xaxis: { color: '#666666', gridcolor: 'rgba(0,0,0,0.1)', title: 'Frequency' },
        yaxis: { color: '#333333', automargin: true },
        margin: { t: 20, r: 80, b: 40, l: 120 }
    };

    Plotly.newPlot('keywordBar', [trace], layout, {responsive: true, displayModeBar: false});
}

function createMonthlyActivityHeatmap(data) {
    const container = document.getElementById('monthlyHeatmap');
    if (!container) return;
    
    // 清除容器内容
    container.innerHTML = '';

    const monthCategoryCounts = {};
    const allMonths = new Set();
    const categories = [...new Set(data.map(d => d.category))].filter(c => c !== 'unknown');

    data.forEach(d => {
        const month = d.date.substring(0, 7);
        const category = d.category || 'unknown';
        allMonths.add(month);
        if (!monthCategoryCounts[month]) monthCategoryCounts[month] = {};
        monthCategoryCounts[month][category] = (monthCategoryCounts[month][category] || 0) + 1;
    });

    const sortedMonths = Array.from(allMonths).sort();
    
    const zValues = categories.map(cat => {
        return sortedMonths.map(month => {
            const monthTotal = Object.values(monthCategoryCounts[month] || {}).reduce((a, b) => a + b, 0);
            const catCount = (monthCategoryCounts[month] || {})[cat] || 0;
            return monthTotal > 0 ? parseFloat((catCount / monthTotal * 100).toFixed(1)) : 0;
        });
    });

    const trace = {
        z: zValues,
        x: sortedMonths,
        y: categories,
        type: 'heatmap',
        // 绿色系配色：数值越大颜色越深
        colorscale: [
            [0, '#dcfce7'],      // 最浅（淡黄绿）- 数值最小
            [0.25, '#86efac'],   // 浅绿
            [0.5, '#4ade80'],    // 中绿
            [0.75, '#16a34a'],   // 深绿
            [1, '#14532d']       // 最深绿 - 数值最大
        ],
        showscale: true,
        // 自定义悬停模板，只显示三行内容，不显示xyz
        hovertemplate: 
            '<b>%{y}</b><br>' +                    // 第一行：类别名
            'Month: %{x}<br>' +                    // 第二行：月份
            'Proportion: %{z:.1f}%<extra></extra>' // 第三行：百分比，<extra>去掉默认的trace信息
    };

    const layout = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        xaxis: { 
            color: '#666666', 
            tickangle: -45,
            showgrid: false
        },
        yaxis: { 
            color: '#333333',
            showgrid: false
        },
        margin: { t: 40, r: 100, b: 80, l: 120 },
        // 确保悬停标签样式适配白色背景
        hoverlabel: {
            bgcolor: 'rgba(255,255,255,0.95)',
            bordercolor: '#059669',
            font: { color: '#333333', size: 12 }
        }
    };

    const config = {
        responsive: true,
        displayModeBar: false
    };

    Plotly.newPlot('monthlyHeatmap', [trace], layout, config);
}

// ==================== 5类Sentiment使用蓝绿黄红紫 ====================
function createSentimentWaveChart(data) {
    const container = document.getElementById('sentimentWave');
    if (!container) return;
    
    // 清除容器内容
    container.innerHTML = '';

    const dateSentiment = {};
    const dates = [...new Set(data.map(d => d.date))].sort();
    
    // 如果日期太多，按月聚合
    const aggregateByMonth = dates.length > 30;
    const timeKeys = aggregateByMonth ? 
        [...new Set(dates.map(d => d.substring(0, 7)))] : dates;

    // 5类Sentiment - 蓝绿黄红紫
    const sentiments = ['positive', 'mildly positive', 'neutral', 'mildly negative', 'negative'];
    const colors = { 
        'positive': '#3b82f6',        // 蓝色
        'mildly positive': '#22c55e', // 绿色
        'neutral': '#eab308',         // 黄色
        'mildly negative': '#ef4444', // 红色
        'negative': '#a855f7'         // 紫色
    };

    // 初始化计数
    timeKeys.forEach(key => {
        dateSentiment[key] = { 
            'positive': 0, 
            'mildly positive': 0, 
            'neutral': 0, 
            'mildly negative': 0, 
            'negative': 0 
        };
    });

    // 统计每个时间点的sentiment数量
    data.forEach(d => {
        const key = aggregateByMonth ? d.date.substring(0, 7) : d.date;
        const sent = d.sentiment || 'neutral';
        if (dateSentiment[key] && dateSentiment[key][sent] !== undefined) {
            dateSentiment[key][sent]++;
        }
    });

    // 创建traces（保持5个独立的trace）
    const traces = sentiments.map(sent => ({
        x: timeKeys,
        y: timeKeys.map(d => dateSentiment[d][sent]),
        name: sent,
        fill: 'tonexty',
        mode: 'lines',
        line: { color: colors[sent], width: 2 },
        stackgroup: 'one'
    }));

    const layout = {
        paper_bgcolor: 'rgba(0,0,0,0)',
        plot_bgcolor: 'rgba(0,0,0,0)',
        xaxis: { 
            color: '#666666', 
            title: aggregateByMonth ? 'Month' : 'Date',
            showgrid: true,
            gridcolor: 'rgba(0,0,0,0.1)'
        },
        yaxis: { 
            color: '#666666', 
            title: 'Count',
            showgrid: true,
            gridcolor: 'rgba(0,0,0,0.1)'
        },
        legend: { 
            x: 0.5, 
            y: 1.15, 
            orientation: 'h', 
            xanchor: 'center', 
            font: { color: '#333333' } 
        },
        margin: { t: 60, r: 20, b: 60, l: 60 },
        hovermode: 'x unified'
    };

    Plotly.newPlot('sentimentWave', traces, layout, {responsive: true});
}

// ==================== 神经网络图（简化版 - 只保留Reset） ====================
function ensureD3Loaded(callback) {
    if (typeof d3 !== 'undefined') {
        if (callback) callback();
        return;
    }
    
    const script = document.createElement('script');
    script.src = 'https://d3js.org/d3.v7.min.js';
    script.onload = () => {
        // 同时加载d3-cloud用于词云
        const cloudScript = document.createElement('script');
        cloudScript.src = 'https://cdn.jsdelivr.net/npm/d3-cloud@1.2.5/build/d3.layout.cloud.js';
        cloudScript.onload = () => {
            if (callback) callback();
        };
        document.head.appendChild(cloudScript);
    };
    document.head.appendChild(script);
}

function initNeuralNetwork() {
    if (!document.getElementById('neuralNetworkSection')) {
        createNeuralNetworkUI();
    }
    
    if (filteredData.length === 0) return;
    
    const processed = processDataForNetwork(filteredData);
    renderNeuralNetwork(processed);
}

function createNeuralNetworkUI() {
    const dashboard = document.querySelector('.dashboard') || document.body;
    
    const section = document.createElement('div');
    section.id = 'neuralNetworkSection';
    section.className = 'chart-container neural-section';
    section.innerHTML = `
        <div class="chart-title">
            <span class="pulse-dot"></span>
            Neural Network Graph
            <span class="subtitle">Semantic Association Network</span>
        </div>
        <div class="neural-controls">
            <button class="neural-btn" onclick="resetNetwork()">Reset View</button>
        </div>
        <div id="neuralNetworkViz"></div>
        <div class="network-legend" id="networkLegend"></div>
        <div class="network-stats">
            <span>Nodes: <b id="nodeCount">0</b></span>
            <span>Links: <b id="linkCount">0</b></span>
            <span>Clusters: <b id="clusterCount">0</b></span>
        </div>
    `;
    
    dashboard.appendChild(section);
    addNeuralNetworkStyles();
}

function addNeuralNetworkStyles() {
    if (document.getElementById('neuralNetworkStyles')) return;
    
    const style = document.createElement('style');
    style.id = 'neuralNetworkStyles';
    style.textContent = `
        .neural-section {
            background: #ffffff;
            border-radius: 15px;
            padding: 20px;
            margin: 20px 0;
            border: 1px solid #e2e8f0;
        }
        .pulse-dot {
            display: inline-block;
            width: 10px;
            height: 10px;
            background: #059669;
            border-radius: 50%;
            margin-right: 8px;
            animation: pulse 2s infinite;
        }
        @keyframes pulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.5; transform: scale(1.2); }
        }
        .subtitle {
            margin-left: auto;
            font-size: 0.8em;
            color: #64748b;
            text-transform: uppercase;
            letter-spacing: 1px;
        }
        .neural-controls {
            display: flex;
            gap: 10px;
            margin: 15px 0;
            flex-wrap: wrap;
        }
        .neural-btn {
            padding: 6px 14px;
            background: rgba(5,150,105,0.1);
            border: 1px solid rgba(5,150,105,0.3);
            color: #059669;
            border-radius: 15px;
            cursor: pointer;
            font-size: 0.85em;
            transition: all 0.3s;
        }
        .neural-btn:hover {
            background: #059669;
            color: #ffffff;
        }
        #neuralNetworkViz {
            width: 100%;
            height: 600px;
            border-radius: 10px;
            background: rgba(255,255,255,0.5);
            border: 1px solid #e2e8f0;
        }
        .network-legend {
            display: flex;
            gap: 15px;
            margin-top: 10px;
            flex-wrap: wrap;
            font-size: 0.85em;
        }
        .legend-item {
            display: flex;
            align-items: center;
            gap: 5px;
            color: #333333;
        }
        .legend-dot {
            width: 10px;
            height: 10px;
            border-radius: 50%;
        }
        .network-stats {
            display: flex;
            gap: 30px;
            margin-top: 10px;
            font-size: 0.9em;
            color: #64748b;
        }
        .network-stats b {
            color: #059669;
        }
        .node-label {
            font-size: 10px;
            fill: #333333;
            text-anchor: middle;
            pointer-events: none;
            text-shadow: 0 0 3px rgba(255,255,255,0.8);
        }
        .tooltip {
            position: absolute;
            padding: 12px;
            background: rgba(255,255,255,0.95);
            border: 1px solid #059669;
            border-radius: 8px;
            color: '#333333';
            font-size: 0.85em;
            pointer-events: none;
            opacity: 0;
            transition: opacity 0.2s;
            max-width: 250px;
            z-index: 1000;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
        }
    `;
    document.head.appendChild(style);
}

function processDataForNetwork(data) {
    const nodes = [];
    const links = [];
    const conceptMap = new Map(); // 概念 -> 节点ID
    
    // 限制节点数量保证性能
    const maxNodes = Math.min(data.length, 100);
    const selectedData = data.slice(0, maxNodes);
    
    // 动态颜色映射（基于实际存在的类别）
    const categories = [...new Set(selectedData.map(d => d.category))];
    const colorScale = d3.scaleOrdinal()
        .domain(categories)
        .range(['#059669', '#ef4444', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899']);
    
    // 1. 创建推文节点
    selectedData.forEach((d, i) => {
        const nodeId = `tweet_${i}`;
        const engagement = d.engagement || Math.floor(Math.random() * 100);
        
        nodes.push({
            id: nodeId,
            type: 'tweet',
            group: d.category || 'unknown',
            sentiment: d.sentiment || 'neutral',
            engagement: engagement,
            text: d.tweet_text,
            date: d.date,
            author: d.author || 'unknown',
            color: colorScale(d.category) || '#888',
            radius: Math.max(6, Math.min(20, Math.sqrt(engagement) + 5))
        });
        
        // 2. 提取概念并创建连接
        const concepts = extractNetworkKeywords(d.tweet_text);
        concepts.forEach(concept => {
            let conceptId;
            if (conceptMap.has(concept)) {
                conceptId = conceptMap.get(concept);
            } else {
                conceptId = `concept_${conceptMap.size}`;
                conceptMap.set(concept, conceptId);
                nodes.push({
                    id: conceptId,
                    type: 'concept',
                    text: concept,
                    group: 'concept',
                    // Concept节点使用浅灰色
                    color: '#9ca3af',
                    radius: 8,
                    conceptCount: 1
                });
            }
            
            // 找到概念节点并增加计数
            const conceptNode = nodes.find(n => n.id === conceptId);
            if (conceptNode) conceptNode.conceptCount++;
            
            links.push({
                source: nodeId,
                target: conceptId,
                value: 1,
                type: 'contains'
            });
        });
    });
    
    // 3. 创建推文之间的语义连接（基于概念重叠）
    const tweetNodes = nodes.filter(n => n.type === 'tweet');
    for (let i = 0; i < tweetNodes.length; i++) {
        for (let j = i + 1; j < tweetNodes.length; j++) {
            const t1 = tweetNodes[i];
            const t2 = tweetNodes[j];
            
            // 获取两个推文的概念
            const concepts1 = new Set(links
                .filter(l => l.source === t1.id && l.type === 'contains')
                .map(l => l.target));
            const concepts2 = new Set(links
                .filter(l => l.source === t2.id && l.type === 'contains')
                .map(l => l.target));
            
            // 计算重叠
            const intersection = [...concepts1].filter(x => concepts2.has(x));
            if (intersection.length > 0) {
                links.push({
                    source: t1.id,
                    target: t2.id,
                    value: intersection.length * 0.5,
                    type: 'semantic'
                });
            }
        }
    }
    
    // 更新图例
    updateNetworkLegend(categories, colorScale);
    
    return { nodes, links };
}

function updateNetworkLegend(categories, colorScale) {
    const legend = document.getElementById('networkLegend');
    if (!legend) return;
    
    let html = '';
    categories.forEach(cat => {
        html += `
            <div class="legend-item">
                <span class="legend-dot" style="background: ${colorScale(cat)}"></span>
                ${cat}
            </div>
        `;
    });
    // 图例中Concept也显示为浅灰色
    html += `
        <div class="legend-item">
            <span class="legend-dot" style="background: #9ca3af"></span>
            Concept
        </div>
    `;
    legend.innerHTML = html;
}

// ==================== 修改2: Neural Network连线使用深灰色 ====================
function renderNeuralNetwork(data) {
    const container = document.getElementById('neuralNetworkViz');
    if (!container) return;
    container.innerHTML = '';
    
    const width = container.clientWidth;
    const height = 600;
    
    const svg = d3.select('#neuralNetworkViz')
        .append('svg')
        .attr('width', width)
        .attr('height', height);
    
    // 创建力导向模拟
    const simulation = d3.forceSimulation(data.nodes)
        .force('link', d3.forceLink(data.links)
            .id(d => d.id)
            .distance(d => d.type === 'contains' ? 50 : 120)
            .strength(d => d.type === 'contains' ? 0.8 : 0.2))
        .force('charge', d3.forceManyBody()
            .strength(d => d.type === 'concept' ? -80 : -150))
        .force('center', d3.forceCenter(width / 2, height / 2))
        .force('collision', d3.forceCollide().radius(d => d.radius + 5));
    
    neuralNetworkSimulation = simulation;
    
    // 绘制连线 - 使用深灰色替代原来的绿色
    const link = svg.append('g')
        .selectAll('line')
        .data(data.links)
        .join('line')
        .attr('stroke', '#6b7280')  // 深灰色，替代原来的 '#059669' 和 '#f59e0b'
        .attr('stroke-opacity', 0.4)
        .attr('stroke-width', d => Math.sqrt(d.value));
    
    // 绘制节点
    const node = svg.append('g')
        .selectAll('g')
        .data(data.nodes)
        .join('g')
        .call(d3.drag()
            .on('start', dragstarted)
            .on('drag', dragged)
            .on('end', dragended));
    
    // 节点圆圈
    node.append('circle')
        .attr('r', d => d.radius)
        .attr('fill', d => d.color)
        .attr('stroke', '#fff')
        .attr('stroke-width', 1.5)
        .style('cursor', 'pointer');
    
    // 概念节点特殊样式 - 浅灰色外圈
    node.filter(d => d.type === 'concept')
        .append('circle')
        .attr('r', d => d.radius + 3)
        .attr('fill', 'none')
        .attr('stroke', '#d1d5db')  // 更浅的灰色外圈
        .attr('stroke-width', 2)
        .attr('opacity', 0.6);
    
    // 标签
    const labels = svg.append('g')
        .selectAll('text')
        .data(data.nodes.filter(d => d.type === 'concept' || d.engagement > 30))
        .join('text')
        .attr('class', 'node-label')
        .attr('dy', d => d.radius + 12)
        .text(d => d.type === 'concept' ? d.text.replace(/_/g, ' ') : 
              d.text ? d.text.substring(0, 12) + '...' : '');
    
    // Tooltip
    const tooltip = d3.select('#neuralNetworkViz')
        .append('div')
        .attr('class', 'tooltip');
    
    // 交互
    node.on('mouseover', function(event, d) {
        // 高亮连接 - 悬停时加深颜色
        link.style('stroke-opacity', l => 
            (l.source.id === d.id || l.target.id === d.id) ? 0.8 : 0.1
        );
        
        // 显示tooltip
        let content = '';
        if (d.type === 'tweet') {
            content = `
                <div style="color: ${d.color}; font-weight: bold; margin-bottom: 5px;">${d.group}</div>
                <div style="margin-bottom: 8px; line-height: 1.4;">${d.text.substring(0, 100)}${d.text.length > 100 ? '...' : ''}</div>
                <div style="font-size: 0.9em; color: #64748b;">
                    Engagement: ${d.engagement} | ${d.sentiment} | ${d.date}
                </div>
            `;
        } else {
            content = `
                <div style="color: #6b7280; font-weight: bold; margin-bottom: 5px;">Concept</div>
                <div style="font-size: 1.1em; margin-bottom: 5px;">${d.text.replace(/_/g, ' ')}</div>
                <div style="font-size: 0.9em; color: #64748b;">Appears in ${d.conceptCount} tweets</div>
            `;
        }
        
        tooltip.html(content)
            .style('left', (event.pageX + 10) + 'px')
            .style('top', (event.pageY - 10) + 'px')
            .style('opacity', 1);
    })
    .on('mouseout', () => {
        link.style('stroke-opacity', 0.4);
        tooltip.style('opacity', 0);
    });
    
    // 更新位置
    simulation.on('tick', () => {
        link
            .attr('x1', d => d.source.x)
            .attr('y1', d => d.source.y)
            .attr('x2', d => d.target.x)
            .attr('y2', d => d.target.y);
        
        node.attr('transform', d => `translate(${d.x},${d.y})`);
        
        labels
            .attr('x', d => d.x)
            .attr('y', d => d.y);
    });
    
    // 更新统计
    document.getElementById('nodeCount').textContent = data.nodes.length;
    document.getElementById('linkCount').textContent = data.links.length;
    
    const clusters = new Set(data.nodes.filter(n => n.type === 'tweet').map(n => n.group));
    document.getElementById('clusterCount').textContent = clusters.size;
    
    function dragstarted(event, d) {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
    }
    
    function dragged(event, d) {
        d.fx = event.x;
        d.fy = event.y;
    }
    
    function dragended(event, d) {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
    }
}

function resetNetwork() {
    if (neuralNetworkSimulation) {
        neuralNetworkSimulation.alpha(1).restart();
    }
}

// ==================== 排除词管理 ====================
function handleExcludeInput(event) {
    if (event.key === 'Enter') {
        addExcludedWords();
    }
}

function addExcludedWords() {
    const input = document.getElementById('excludeWordsInput');
    if (!input) return;
    
    const words = input.value.toLowerCase().split(',').map(w => w.trim()).filter(w => w);
    words.forEach(word => excludedWords.add(word));
    
    input.value = '';
    updateExcludedTags();
    updateDashboard();
}

function removeExcludedWord(word) {
    excludedWords.delete(word);
    updateExcludedTags();
    updateDashboard();
}

function updateExcludedTags() {
    const container = document.getElementById('excludedTags');
    if (!container) return;
    
    container.innerHTML = '';
    excludedWords.forEach(word => {
        const tag = document.createElement('div');
        tag.className = 'excluded-tag';
        tag.innerHTML = `${word} <button onclick="removeExcludedWord('${word}')">×</button>`;
        container.appendChild(tag);
    });
}

function toggleWordCloudOption(option) {
    wordCloudOptions[option] = !wordCloudOptions[option];
    updateDashboard();
}

// ==================== 主更新函数 ====================
function updateDashboard() {
    filteredData = filterData();
    
    if (filteredData.length === 0) {
        showEmptyState();
        return;
    }
    
    const keywordFrequencies = calculateKeywordFrequencies(filteredData);
    
    createWordCloud(keywordFrequencies);
    createKeywordBarChart(keywordFrequencies);
    createMonthlyActivityHeatmap(filteredData);
    createSentimentWaveChart(filteredData);
    
    // 更新神经网络
    if (document.getElementById('neuralNetworkSection')) {
        const processed = processDataForNetwork(filteredData);
        renderNeuralNetwork(processed);
    }
}

function resetFilters() {
    ['categoryFilter', 'sentimentFilter', 'yearFilter'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'all';
    });
    
    excludedWords.clear();
    updateExcludedTags();
    
    wordCloudOptions = { ignoreCase: true, ignoreNumbers: true };
    const ignoreCase = document.getElementById('ignoreCase');
    const ignoreNumbers = document.getElementById('ignoreNumbers');
    if (ignoreCase) ignoreCase.checked = true;
    if (ignoreNumbers) ignoreNumbers.checked = true;
    
    updateDashboard();
}

// ==================== 启动 ====================
window.onload = function() {
    ensureD3Loaded(() => {
        initDashboard();
    });
};

window.onresize = function() {
    // 重绘需要响应式的图表
    if (filteredData.length > 0) {
        const keywordFrequencies = calculateKeywordFrequencies(filteredData);
        createWordCloud(keywordFrequencies);
        
        if (document.getElementById('neuralNetworkViz')) {
            const processed = processDataForNetwork(filteredData);
            renderNeuralNetwork(processed);
        }
    }
    
    // Plotly图表自动响应
    ['keywordBar', 'sentimentWave', 'monthlyHeatmap'].forEach(id => {
        const el = document.getElementById(id);
        if (el && el.data) {
            Plotly.Plots.resize(el);
        }
    });
};