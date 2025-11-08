// 桥通信模块 - 模拟 Native <-> JS 双向通信
(function (global) {
	'use strict';

	class Bridge {
		constructor() {
			this.jsWorker = null;
			this.messageHandlers = {
				fromJS: [],
				fromNative: []
			};
			this.messageQueue = [];
			this.isJSReady = false;

			console.log('[Bridge] 桥初始化');
		}

		// 初始化 JS 引擎（使用 Web Worker 模拟）
		initJSEngine() {
			// 创建 service.js 的 Blob URL
			const serviceCode = this.loadServiceCode();
			const blob = new Blob([serviceCode], { type: 'application/javascript' });
			const workerUrl = URL.createObjectURL(blob);

			this.jsWorker = new Worker(workerUrl);

			// 监听来自 JS 层的消息
			this.jsWorker.onmessage = event => {
				const message = event.data;
				console.log('[Bridge] 收到 JS 层消息:', message);

				if (message.type === 'JS_READY') {
					this.isJSReady = true;
					this.flushMessageQueue();
				}

				this.messageHandlers.fromJS.forEach(handler => handler(message));
			};

			console.log('[Bridge] JS 引擎初始化完成');
		}

		// 加载 service.js 代码
		loadServiceCode() {
			// 这里直接嵌入 service.js 的代码
			return `
        ${this.getServiceJSCode()}
      `;
		}

		// 获取 service.js 代码（内联）
		getServiceJSCode() {
			return `
// Service.js - 业务逻辑层（运行在 JS 引擎中）

class VirtualDOM {
  constructor(tag, props, children) {
    this.tag = tag;
    this.props = props || {};
    this.children = children || [];
    this.id = VirtualDOM.generateId();
  }

  static idCounter = 0;
  static generateId() {
    return 'vdom_' + (++VirtualDOM.idCounter);
  }
}

class ReactDSL {
  constructor() {
    this.currentVDOM = null;
    this.state = {
      count: 0,
      message: '欢迎使用 React DSL Native 模拟'
    };
    console.log('[Service] ReactDSL 初始化');
  }

  // 创建虚拟 DOM
  createElement(tag, props, ...children) {
    return new VirtualDOM(tag, props, children.flat());
  }

  // 渲染函数
  render() {
    const { count, message } = this.state;
    
    return this.createElement('View', { id: 'root' },
      this.createElement('Text', { text: message }),
      this.createElement('Text', { text: \`当前计数: \${count}\` }),
      this.createElement('Button', { 
        title: '增加计数', 
        onPress: 'handleIncrement' 
      }),
      this.createElement('Button', { 
        title: '重置计数', 
        onPress: 'handleReset' 
      })
    );
  }

  // 事件处理
  handleIncrement() {
    console.log('[Service] 处理增加计数事件');
    this.setState({ count: this.state.count + 1 });
  }

  handleReset() {
    console.log('[Service] 处理重置计数事件');
    this.setState({ count: 0 });
  }

  // 状态更新
  setState(newState) {
    const oldState = { ...this.state };
    this.state = { ...this.state, ...newState };
    console.log('[Service] 状态更新:', oldState, '->', this.state);
    
    // 触发重新渲染
    this.update();
  }

  // 初始化渲染
  mount() {
    console.log('[Service] 执行初始化渲染');
    const vdom = this.render();
    this.currentVDOM = vdom;
    
    const instructions = this.vdomToInstructions(vdom);
    this.sendToNative({
      type: 'RENDER',
      payload: instructions
    });
  }

  // 更新渲染
  update() {
    console.log('[Service] 执行更新渲染');
    const newVDOM = this.render();
    const instructions = this.diff(this.currentVDOM, newVDOM);
    this.currentVDOM = newVDOM;
    
    if (instructions.length > 0) {
      this.sendToNative({
        type: 'RENDER',
        payload: instructions
      });
    }
  }

  // 虚拟 DOM 转换为渲染指令
  vdomToInstructions(vdom, parentId = null) {
    const instructions = [];
    
    const createInstruction = (node, parent) => {
      instructions.push({
        type: 'CREATE',
        payload: {
          id: node.id,
          tag: node.tag,
          props: node.props,
          parentId: parent
        }
      });
      
      node.children.forEach(child => {
        if (child instanceof VirtualDOM) {
          createInstruction(child, node.id);
        }
      });
    };
    
    createInstruction(vdom, parentId);
    return instructions;
  }

  // 简单的 Diff 算法
  diff(oldVDOM, newVDOM) {
    const instructions = [];
    
    // 简化版：直接删除旧的，创建新的
    if (oldVDOM) {
      this.collectDeleteInstructions(oldVDOM, instructions);
    }
    
    const createInstructions = this.vdomToInstructions(newVDOM);
    instructions.push(...createInstructions);
    
    return instructions;
  }

  collectDeleteInstructions(vdom, instructions) {
    vdom.children.forEach(child => {
      if (child instanceof VirtualDOM) {
        this.collectDeleteInstructions(child, instructions);
      }
    });
    
    instructions.push({
      type: 'DELETE',
      payload: { id: vdom.id }
    });
  }

  // 发送消息到 Native
  sendToNative(message) {
    console.log('[Service] 发送消息到 Native:', message);
    self.postMessage(message);
  }

  // 处理来自 Native 的事件
  handleEvent(eventName, params) {
    console.log('[Service] 处理事件:', eventName, params);
    if (typeof this[eventName] === 'function') {
      this[eventName](params);
    }
  }
}

// 初始化应用
const app = new ReactDSL();

// 监听来自 Native 的消息
self.onmessage = function(event) {
  const message = event.data;
  console.log('[Service] 收到 Native 消息:', message);
  
  switch(message.type) {
    case 'NATIVE_READY':
      app.mount();
      break;
    case 'EVENT':
      app.handleEvent(message.payload.eventName, message.payload.params);
      break;
  }
};

// 通知 Native JS 引擎已准备就绪
self.postMessage({
  type: 'JS_READY',
  payload: {}
});

console.log('[Service] JS 业务层初始化完成');
      `;
		}

		// 发送消息到 JS 层
		sendToJS(message) {
			if (!this.isJSReady) {
				this.messageQueue.push(message);
				console.log('[Bridge] JS 未就绪，消息加入队列');
				return;
			}

			console.log('[Bridge] 发送消息到 JS 层:', message);
			this.jsWorker.postMessage(message);
		}

		// 发送消息到 Native 层
		sendToNative(message) {
			console.log('[Bridge] 发送消息到 Native 层:', message);
			this.messageHandlers.fromJS.forEach(handler => handler(message));
		}

		// 刷新消息队列
		flushMessageQueue() {
			console.log('[Bridge] 刷新消息队列，共', this.messageQueue.length, '条消息');
			while (this.messageQueue.length > 0) {
				const message = this.messageQueue.shift();
				this.sendToJS(message);
			}
		}

		// 注册来自 JS 层的消息处理器
		onMessageFromJS(handler) {
			this.messageHandlers.fromJS.push(handler);
		}

		// 注册来自 Native 层的消息处理器
		onMessageFromNative(handler) {
			this.messageHandlers.fromNative.push(handler);
		}
	}

	// 创建全局桥实例
	const bridge = new Bridge();

	// 自动初始化 JS 引擎
	if (typeof window !== 'undefined') {
		window.addEventListener('load', () => {
			bridge.initJSEngine();
		});
	}

	// 导出到全局
	global.bridge = bridge;
})(typeof window !== 'undefined' ? window : self);
